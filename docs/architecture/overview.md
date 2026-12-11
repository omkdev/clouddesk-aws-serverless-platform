# CloudDesk Architecture Overview

## Application Overview

CloudDesk is an AWS serverless support ticket
management application.

## Main Components

### Frontend
React application hosted on Amazon S3 and delivered
through Amazon CloudFront.

### Authentication
Amazon Cognito manages user registration,
authentication and identity.

### API Layer
Amazon API Gateway exposes HTTP endpoints.

### Backend
AWS Lambda executes application business logic.

### Database
Amazon DynamoDB stores application data.

### File Storage
Amazon S3 stores private ticket attachments.

### Background Processing
Amazon SQS handles asynchronous notification jobs.

### Scheduled Processing
Amazon EventBridge triggers scheduled SLA monitoring.

### Monitoring
Amazon CloudWatch collects application logs
and monitoring information.

## Security Principles

- Least-privilege IAM permissions.
- Cognito-based authentication.
- Backend authorization for every protected resource.
- Private S3 buckets.
- Presigned URLs for attachment uploads.
- No AWS credentials committed to GitHub.

## Deployment

Terraform will manage AWS infrastructure.

GitHub Actions will automate testing and deployment
using GitHub OIDC.
