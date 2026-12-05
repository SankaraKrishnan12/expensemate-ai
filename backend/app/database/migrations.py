from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine


def ensure_user_columns(engine: Engine) -> None:
    """Add nullable ownership columns to databases created before authentication."""
    with engine.begin() as connection:
        inspector = inspect(connection)
        tables = set(inspector.get_table_names())
        for table in ("expenses", "savings_goals"):
            if table not in tables:
                continue
            columns = {column["name"] for column in inspector.get_columns(table)}
            if "user_id" not in columns:
                connection.execute(
                    text(f"ALTER TABLE {table} ADD COLUMN user_id INTEGER REFERENCES users(id)")
                )
            connection.execute(
                text(f"CREATE INDEX IF NOT EXISTS ix_{table}_user_id ON {table} (user_id)")
            )
