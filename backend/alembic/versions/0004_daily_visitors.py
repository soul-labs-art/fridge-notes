"""Count the distinct visitors of a fridge per UTC day (T11, S18).

`fridge_visits` holds one client hash per fridge and day and is scrubbed once older than the
retention period; `fridge_visitor_totals` keeps each day's total forever.
"""

import sqlalchemy as sa
from alembic import op

revision = "0004_daily_visitors"
down_revision = "0003_history_indexes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "fridge_visits",
        sa.Column("fridge_id", sa.Uuid(), sa.ForeignKey("fridges.id"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("visitor_hash", sa.LargeBinary(), primary_key=True),
    )
    op.create_table(
        "fridge_visitor_totals",
        sa.Column("fridge_id", sa.Uuid(), sa.ForeignKey("fridges.id"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("fridge_visitor_totals")
    op.drop_table("fridge_visits")
