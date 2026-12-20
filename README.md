# Record 2.0

**Record 2.0 Incident Reporting System** — an independent rebuild of the Record platform designed for rapid, evidence-first incident reporting, adaptive AI-guided intake, report tracking, and coordinator triage.

## Planned Core Flows
- **Homepage (`/`)**: Entry point for reporters and coordinators
- **Rapid Evidence-First (`/report/rapid`)**: Fast incident & evidence submission
- **Adaptive AI Conversation (`/report/conversation`)**: Guided incident reporting
- **Report Review (`/report/preview`)**: Pre-submission review and editing
- **Confirmation (`/report/success/:code`)**: Tracking code confirmation
- **Track Report (`/track/:code`)**: Public/reporter status tracking
- **My Reports (`/my-reports`)**: Reporter report history
- **Coordinator Workspace (`/coordinator`)**: Triage and incident management

## Local Setup
1. Copy `.env.example` to `.env` and configure local environment values.
2. Never commit `.env`, database files, backups, or private uploads.
