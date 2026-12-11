# CloudDesk

## AWS Serverless Support Ticket Management Platform

CloudDesk is a cloud-native support ticket management
platform designed to help companies manage customer
support requests efficiently.

The platform provides a centralized system where
customers can create support tickets, support agents
can resolve issues, managers can monitor performance,
and administrators can manage the platform.

## Project Goals

- Build a serverless application on AWS.
- Implement secure user authentication.
- Create role-based access control.
- Manage support tickets and comments.
- Store ticket attachments securely.
- Implement asynchronous notifications.
- Monitor SLA deadlines.
- Automate AWS infrastructure using Terraform.
- Implement CI/CD using GitHub Actions.

## Technology Stack

### Frontend
- React
- Vite
- Tailwind CSS
- Axios

### Backend
- Node.js
- JavaScript
- AWS Lambda
- AWS SDK for JavaScript v3
- API Gateway

### AWS Services
- Amazon Cognito
- Amazon DynamoDB
- Amazon S3
- Amazon CloudFront
- Amazon SQS
- Amazon EventBridge
- Amazon CloudWatch

### Infrastructure and DevOps
- Terraform
- GitHub Actions
- AWS IAM
- GitHub OIDC

## User Roles

1. Customer
2. Support Agent
3. Manager
4. Administrator

## Architecture

CloudDesk follows a serverless architecture using
managed AWS services.

The application separates frontend delivery,
authentication, backend processing, data storage,
and asynchronous operations.

## Project Status

Currently in development.

The application is fully functional locally: a Node.js HTTP backend
(`backend/src/app.js`) backed by a local SQLite database
(`backend/data/clouddesk.db`, created automatically on first run) serves
the React frontend, which talks to it through the Vite dev proxy at `/api`.
The original AWS Lambda/DynamoDB/Cognito modules under `backend/src/`
(repositories, services, middleware) are retained for the future AWS
migration and are not used by the local server. There is no Terraform and
no AWS integration in the local build.

### Running locally (PowerShell, VS Code)

Prerequisite: Node.js 22.5 or newer (uses the built-in `node:sqlite`).

Terminal 1 — backend (http://localhost:3000):

```powershell
cd "D:\PROJECT\PERSONAL PROJECTS\clouddesk\backend"
npm install
npm run dev
```

Terminal 2 — frontend (http://localhost:5173):

```powershell
cd "D:\PROJECT\PERSONAL PROJECTS\clouddesk\frontend"
npm install
npm run dev
```

Then open http://localhost:5173 in your browser.

Demo accounts (seeded on first start):

| Role           | Email                        | Password       |
|----------------|------------------------------|----------------|
| Admin          | admin@clouddesk.local        | Admin123!      |
| Manager        | manager@clouddesk.local      | Manager123!    |
| Support Agent  | agent@clouddesk.local        | Agent123!      |
| Support Agent  | agent2@clouddesk.local       | Agent123!      |
| Customer       | customer@clouddesk.local     | Customer123!   |
| Customer       | customer2@clouddesk.local    | Customer123!   |

Anyone can also register a new customer account from the Register page.
On first start the database is seeded with demo users and sample tickets
(including overdue ones, so SLA dashboards have data). To reset local
data, stop the backend and delete `backend/data/` and `backend/uploads/`.

Uploaded attachments are stored under `backend/uploads/<ticketId>/` and
served through authenticated download endpoints. Passwords are hashed
with scrypt; sessions are server-side tokens (7-day expiry) presented as
a Bearer token and an HttpOnly cookie.

### Tests

```powershell
cd "D:\PROJECT\PERSONAL PROJECTS\clouddesk\backend"
npm test
```

Runs the Node test suites in `backend/tests/` (auth, tickets,
conversations, notifications/activity, admin/reports, attachments,
persistence across server restarts, and the eight end-to-end acceptance
workflows A–H) against a real HTTP server on a temporary SQLite database.

## AWS Region

Asia Pacific (Mumbai): ap-south-1

## Repository Structure

- frontend/: React application
- backend/: Node.js backend
- infrastructure/: Terraform configuration
- docs/: Project documentation
- tests/: Automated tests
- .github/workflows/: CI/CD workflows
