"""Keep the SHA-256 of the key with which the author can withdraw a note (S7).

Existing notes get NULL: they were pinned before keys existed and cannot be withdrawn.
"""

import sqlalchemy as sa
from alembic import op

revision = "0009_note_withdraw_key"
down_revision = "0008_paper_shapes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("notes", sa.Column("withdraw_key_hash", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    op.drop_column("notes", "withdraw_key_hash")
