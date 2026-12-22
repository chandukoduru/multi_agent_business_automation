import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.graph import context
from app.main import app


class TaskContactTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.payload = {
            "business_type": "Consulting firm",
            "task": "Draft a client introduction email",
            "details": "Prepare a concise introduction for a prospective client.",
            "expected_output": "Professional email draft",
            "contact_name": "Avery Morgan",
            "contact_title": "Operations Lead",
            "contact_company": "Northstar Consulting",
            "contact_phone": "+1 555 010 1234",
            "contact_email": "  Avery@Northstar.example  ",
        }

    def tearDown(self):
        self.client.close()

    def test_contact_details_are_validated_saved_and_passed_to_agents(self):
        with (
            patch("app.main.storage.save_task") as save_task,
            patch(
                "app.main.execute_workflow",
                return_value={
                    "research": "Research notes",
                    "plan": "Plan",
                    "communication": "Draft",
                    "report": "Report",
                },
            ) as execute_workflow,
        ):
            response = self.client.post("/api/tasks", json=self.payload)

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["contact_email"], "avery@northstar.example")
        saved_record = save_task.call_args.args[1]
        workflow_input = execute_workflow.call_args.args[0]
        for key in ("contact_name", "contact_title", "contact_company", "contact_phone"):
            self.assertEqual(saved_record[key], self.payload[key])
            self.assertEqual(workflow_input[key], self.payload[key])
        self.assertEqual(saved_record["contact_email"], "avery@northstar.example")
        agent_context = context(workflow_input)
        self.assertIn("Name: Avery Morgan", agent_context)
        self.assertIn("Title: Operations Lead", agent_context)
        self.assertIn("Company: Northstar Consulting", agent_context)
        self.assertIn("Phone: +1 555 010 1234", agent_context)
        self.assertIn("Email: avery@northstar.example", agent_context)

    def test_invalid_contact_email_is_rejected(self):
        self.payload["contact_email"] = "not-an-email"
        response = self.client.post("/api/tasks", json=self.payload)
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
