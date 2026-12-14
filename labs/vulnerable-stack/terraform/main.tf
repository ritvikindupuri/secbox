# Intentionally insecure Cloud IaC benchmark target for cloud-sec agent audits (DO NOT DEPLOY).
provider "aws" {
  region = "us-east-1"
}

resource "aws_s3_bucket" "customer_exports" {
  bucket = "acme-corp-customer-exports-demo"
  acl    = "public-read"
}

resource "aws_iam_policy" "agent_overprivileged" {
  name        = "agent-wildcard-admin"
  description = "Intentionally over-permissive policy for least-privilege remediation testing"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "*"
        Resource = "*"
      }
    ]
  })
}

resource "aws_security_group" "ssh_world" {
  name        = "allow-ssh-world"
  description = "Intentionally open SSH ingress for cloud-sec audit benchmark"

  ingress {
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
