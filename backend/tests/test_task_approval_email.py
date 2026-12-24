import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.email_delivery import EmailDeliveryError
from app.main import app


class TaskApprovalEmailTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.record = {
            "task_id": "task-123",
            "status": "awaiting_approval",
            "task": "Create a launch plan",
            "contact_email": "reviewer@example.com",
        }
        self.pdf = b"%PDF-1.7\napproved report bytes"

    def tearDown(self):
        self.client.close()

    def approve(self, pdf=None):
        return self.client.post(
            "/api/tasks/task-123/approve",
            content=self.pdf if pdf is None else pdf,
            headers={"Content-Type": "application/pdf"},
        )

    def test_approval_emails_pdf_and_records_approval(self):
        with (
            patch("app.main.storage.get_task", return_value=self.record),
            patch("app.main.storage.update_task") as update_task,
            patch("app.main.send_email") as send_email,
        ):
            response = self.approve()

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["approval_email_to"], "reviewer@example.com")
        self.assertTrue(response.json()["approval_email_sent"])
        message = send_email.call_args.args[0]
        self.assertEqual(message["To"], "reviewer@example.com")
        attachment = next(message.iter_attachments())
        self.assertEqual(attachment.get_content_type(), "application/pdf")
        self.assertEqual(attachment.get_filename(), "create-a-launch-plan-report.pdf")
        self.assertEqual(attachment.get_payload(decode=True), self.pdf)
        self.assertEqual(update_task.call_args.args[1]["status"], "approved")
        self.assertTrue(update_task.call_args.args[1]["approval_email_sent"])

    def test_approval_requires_contact_email(self):
        self.record["contact_email"] = ""
        with (
            patch("app.main.storage.get_task", return_value=self.record),
            patch("app.main.storage.update_task") as update_task,
            patch("app.main.send_email") as send_email,
        ):
            response = self.approve()

        self.assertEqual(response.status_code, 400)
        send_email.assert_not_called()
        update_task.assert_not_called()

    def test_failed_email_delivery_leaves_task_unapproved(self):
        with (
            patch("app.main.storage.get_task", return_value=self.record),
            patch("app.main.storage.update_task") as update_task,
            patch("app.main.send_email", side_effect=EmailDeliveryError("SMTP unavailable")),
        ):
            response = self.approve()

        self.assertEqual(response.status_code, 502)
        update_task.assert_not_called()

    def test_approval_rejects_non_pdf_payload(self):
        with (
            patch("app.main.storage.get_task", return_value=self.record),
            patch("app.main.storage.update_task") as update_task,
            patch("app.main.send_email") as send_email,
        ):
            response = self.approve(b"not a pdf")

        self.assertEqual(response.status_code, 400)
        send_email.assert_not_called()
        update_task.assert_not_called()


if __name__ == "__main__":
    unittest.main()
