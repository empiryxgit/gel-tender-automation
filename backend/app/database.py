from collections.abc import Generator
from contextlib import contextmanager

from sqlalchemy import DateTime, JSON, create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

settings = get_settings()
db_url = settings.effective_database_url

connect_args = {'check_same_thread': False} if db_url.startswith('sqlite') else {}

engine = create_engine(
    db_url,
    connect_args=connect_args,
    pool_pre_ping=True,
)

if db_url.startswith('sqlite'):
    @event.listens_for(engine, 'connect')
    def _enable_sqlite_fk(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute('PRAGMA foreign_keys=ON')
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def ensure_pgvector_extension() -> None:
    if settings.neon_pgvector_configured:
        with engine.begin() as conn:
            conn.execute(text('CREATE EXTENSION IF NOT EXISTS vector'))


def _compile_column_default(col: object, is_postgres: bool) -> str | None:
    default = getattr(col, 'default', None)
    col_type = getattr(col, 'type', None)

    if default is not None and getattr(default, 'is_scalar', False):
        arg = default.arg
        if isinstance(arg, bool):
            return 'TRUE' if arg else 'FALSE'
        if isinstance(arg, (int, float)):
            return str(arg)
        if isinstance(arg, str):
            escaped = arg.replace("'", "''")
            return f"'{escaped}'"

    if default is not None and getattr(default, 'is_callable', False):
        if isinstance(col_type, JSON):
            arg_fn = getattr(default, 'arg', None)
            json_literal = "'{}'" if arg_fn is dict else "'[]'"
            return f'{json_literal}::json' if is_postgres else json_literal
        if isinstance(col_type, DateTime):
            return 'CURRENT_TIMESTAMP'

    if not getattr(col, 'nullable', True):
        type_name = type(col_type).__name__.lower()
        if 'bool' in type_name:
            return 'FALSE'
        if 'int' in type_name or 'float' in type_name or 'numeric' in type_name:
            return '0'
        if 'json' in type_name:
            return "'[]'::json" if is_postgres else "'[]'"
        if 'datetime' in type_name:
            return 'CURRENT_TIMESTAMP'
        return "''"

    return None


def _pg_schema_map(conn) -> dict[str, set[str]]:
    rows = conn.execute(
        text(
            'SELECT table_name, column_name '
            'FROM information_schema.columns '
            'WHERE table_schema = current_schema()'
        )
    ).fetchall()
    mapping: dict[str, set[str]] = {}
    for t_name, c_name in rows:
        mapping.setdefault(t_name, set()).add(c_name)
    return mapping


def ensure_schema_columns(target_engine=None) -> list[str]:
    """
    Idempotently adds any missing columns defined on SQLAlchemy models to existing
    tables (critical for Neon PostgreSQL upgrades where create_all skips existing tables).
    Uses a single information_schema query on PostgreSQL so healthy boots do zero DDL.
    """
    eng = target_engine or engine
    is_postgres = eng.dialect.name == 'postgresql'
    added: list[str] = []

    if is_postgres:
        with eng.connect() as probe_conn:
            cols_by_table = _pg_schema_map(probe_conn)
        has_missing_col = any(
            col.name not in cols_by_table[table.name]
            for table in Base.metadata.sorted_tables
            if table.name in cols_by_table
            for col in table.columns
        )
        if not has_missing_col:
            return []

    with eng.begin() as conn:
        if is_postgres:
            conn.execute(text('SELECT pg_advisory_xact_lock(84729104)'))
            cols_by_table = _pg_schema_map(conn)
            existing_tables = set(cols_by_table.keys())
        else:
            inspector = inspect(conn)
            existing_tables = set(inspector.get_table_names())
            cols_by_table = {
                t.name: {c['name'] for c in inspector.get_columns(t.name)}
                for t in Base.metadata.sorted_tables
                if t.name in existing_tables
            }

        preparer = eng.dialect.identifier_preparer

        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue
            existing_cols = cols_by_table.get(table.name, set())
            q_table = preparer.quote(table.name)

            for col in table.columns:
                if col.name in existing_cols:
                    continue
                q_col = preparer.quote(col.name)
                sql_type = col.type.compile(dialect=eng.dialect)
                default_sql = _compile_column_default(col, is_postgres)
                if_not_exists = 'IF NOT EXISTS ' if is_postgres else ''
                null_clause = ' NOT NULL' if (not col.nullable and default_sql is not None) else ''
                default_clause = f' DEFAULT {default_sql}' if default_sql is not None else ''
                stmt = f'ALTER TABLE {q_table} ADD COLUMN {if_not_exists}{q_col} {sql_type}{default_clause}{null_clause}'
                conn.execute(text(stmt))
                added.append(f'{table.name}.{col.name}')

    return added


def ensure_database_schema(target_engine=None) -> None:
    """
    Fast, concurrency-safe schema bootstrap for PostgreSQL and SQLite.
    When all tables and columns already exist, completes in a single read query.
    """
    eng = target_engine or engine
    is_postgres = eng.dialect.name == 'postgresql'
    if is_postgres:
        with eng.connect() as probe_conn:
            cols_by_table = _pg_schema_map(probe_conn)
        missing_tables = [t for t in Base.metadata.sorted_tables if t.name not in cols_by_table]
        missing_cols = any(
            col.name not in cols_by_table[t.name]
            for t in Base.metadata.sorted_tables
            if t.name in cols_by_table
            for col in t.columns
        )
        if not missing_tables and not missing_cols:
            return
        with startup_migration_lock(eng):
            ensure_pgvector_extension()
            with eng.begin() as conn:
                cols_now = _pg_schema_map(conn)
                to_create = [t for t in Base.metadata.sorted_tables if t.name not in cols_now]
                if to_create:
                    Base.metadata.create_all(bind=conn, tables=to_create)
            ensure_schema_columns(eng)
        return

    Base.metadata.create_all(bind=eng)
    ensure_schema_columns(eng)


@contextmanager
def startup_migration_lock(target_engine=None):
    """Serializes multi-worker schema bootstrap and seeding on PostgreSQL."""
    eng = target_engine or engine
    is_postgres = eng.dialect.name == 'postgresql'
    if not is_postgres:
        yield
        return
    with eng.connect().execution_options(isolation_level='AUTOCOMMIT') as lock_conn:
        lock_conn.execute(text('SELECT pg_advisory_lock(84729105)'))
        try:
            yield
        finally:
            lock_conn.execute(text('SELECT pg_advisory_unlock(84729105)'))


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
