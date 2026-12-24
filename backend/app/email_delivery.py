import logging
import smtplib
import ssl
from email.message import EmailMessage

from .config import settings

logger = logging.getLogger(__name__)


class EmailDeliveryError(RuntimeError):
    pass


def send_email(message: EmailMessage) -> None:
    if not settings.smtp_host or not settings.smtp_from_email:
        raise EmailDeliveryError("SMTP email delivery is not configured.")

    context = ssl.create_default_context()
    if settings.smtp_use_ssl:
        server_factory = lambda: smtplib.SMTP_SSL(
            settings.smtp_host, settings.smtp_port, timeout=10, context=context
        )
    else:
        server_factory = lambda: smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10)

    try:
        with server_factory() as server:
            if not settings.smtp_use_ssl and settings.smtp_use_tls:
                server.starttls(context=context)
            if settings.smtp_username and settings.smtp_password:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(message)
    except (OSError, smtplib.SMTPException) as exc:
        logger.exception("Transactional email delivery failed")
        raise EmailDeliveryError("Transactional email delivery failed.") from exc
