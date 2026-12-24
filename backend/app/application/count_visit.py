from dataclasses import dataclass, field
from datetime import UTC
from uuid import UUID

from app.domain.entities import DayVisitors
from app.domain.events import VisitorsCounted
from app.domain.ports import ClientIdentity, Clock, UnitOfWorkFactory


@dataclass(frozen=True)
class CountVisitCommand:
    fridge_id: UUID
    visitor_key: str = field(repr=False)


class CountVisit:
    """A visitor came into the kitchen: count them once for the UTC day, however often they come."""

    def __init__(
        self, uow_factory: UnitOfWorkFactory, identity: ClientIdentity, clock: Clock
    ) -> None:
        self._uow_factory = uow_factory
        self._identity = identity
        self._clock = clock

    async def execute(self, command: CountVisitCommand) -> DayVisitors:
        visitor_hash = self._identity.hash(command.visitor_key)
        at = self._clock().astimezone(UTC)
        async with self._uow_factory() as uow:
            outcome = await uow.visitors.record(command.fridge_id, at, visitor_hash)
            if outcome.new:
                # Announced inside the transaction: delivered on commit, in commit order.
                await uow.events.publish(
                    VisitorsCounted(command.fridge_id, at.date(), outcome.count)
                )
                await uow.commit()
        return DayVisitors(at.date(), outcome.count)
