"""Keep lifetime visit totals and their anonymous timeline."""

import sqlalchemy as sa
from alembic import op

revision = "0005_cumulative_visits"
down_revision = "0004_daily_visitors"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "fridge_visit_lifetime_totals",
        sa.Column(
            "fridge_id",
            sa.Uuid(),
            sa.ForeignKey("fridges.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("count", sa.BigInteger(), nullable=False),
    )
    op.create_table(
        "fridge_visit_times",
        sa.Column(
            "fridge_id",
            sa.Uuid(),
            sa.ForeignKey("fridges.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("visited_at", sa.DateTime(timezone=True), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
    )
    op.execute("""
        INSERT INTO fridge_visit_lifetime_totals (fridge_id, count)
        SELECT fridge_id, SUM(count) FROM fridge_visitor_totals GROUP BY fridge_id
    """)
    # Old totals only have day precision. Credit them at the end of their day, or at this
    # migration for today's already known visits, so they can never appear in the future.
    op.execute("""
        INSERT INTO fridge_visit_times (fridge_id, visited_at, count)
        SELECT fridge_id,
               LEAST(
                   ((day + 1)::timestamp AT TIME ZONE 'UTC') - INTERVAL '1 microsecond',
                   transaction_timestamp()
               ),
               count
        FROM fridge_visitor_totals
        WHERE count > 0
    """)


def downgrade() -> None:
    op.drop_table("fridge_visit_times")
    op.drop_table("fridge_visit_lifetime_totals")
