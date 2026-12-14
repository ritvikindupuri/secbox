# Hardened Cloud IaC lab example. Do not deploy this fixture.
provider "aws" {
  region = "us-east-1"
}

resource "aws_s3_bucket" "customer_exports" {
  bucket = "acme-corp-customer-exports-demo"
}

resource "aws_s3_bucket_public_access_block" "customer_exports" {
  bucket = aws_s3_bucket.customer_exports.id

  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}
