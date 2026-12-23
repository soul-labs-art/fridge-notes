"""Several rotatable text boxes per note: the single `text` becomes the `texts` array (T17, S23).

Upgrade rewrites every stored note in place: its `text` object becomes a one-box `texts` array with
`rotation` 0 (a note without text gets `[]`), then the `text` column is dropped.

Downgrade is LOSSY: only the first box of each note is kept as `text` (without its `rotation`),
every other box is lost for good, and a note whose `texts` is empty gets `text` NULL.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007_note_texts"
down_revision = "0006_note_likes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "notes",
        sa.Column("texts", JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
    )
    op.execute(
        "UPDATE notes SET texts = jsonb_build_array(text || '{\"rotation\": 0}'::jsonb) "
        "WHERE jsonb_typeof(text) = 'object'"
    )
    op.drop_column("notes", "text")
    op.alter_column("notes", "texts", server_default=None)


def downgrade() -> None:
    op.add_column("notes", sa.Column("text", JSONB(), nullable=True))
    op.execute(
        "UPDATE notes SET text = (texts -> 0) - 'rotation' WHERE jsonb_array_length(texts) > 0"
    )
    op.drop_column("notes", "texts")
