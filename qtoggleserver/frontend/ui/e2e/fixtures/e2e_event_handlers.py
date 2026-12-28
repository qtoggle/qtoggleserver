"""An event handler for the end-to-end tests, which only counts the messages it would send."""

from qtoggleserver.core import events as core_events
from qtoggleserver.lib.template_notifications import TemplateNotificationsHandler


class E2ENotifier(TemplateNotificationsHandler):
    DISPLAY_NAME = "E2E Notifier"
    DESCRIPTION = "Sends notifications nowhere."
    PARAMS = {
        "api_key": {"display_name": "API Key", "sensitive": True},
        "recipients": {"display_name": "Recipients"},
    }

    def __init__(self, *, api_key: str, recipients: list[str] | None = None, **kwargs) -> None:
        super().__init__(**kwargs)
        self._api_key: str = api_key

    async def push_message(self, event: core_events.Event, title: str, body: str | None = None, **kwargs) -> None:
        if self._api_key == "wrong":
            raise ValueError(f'can\'t send "{title}"')
