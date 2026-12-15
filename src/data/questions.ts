import type { Question } from '../lib/types';

/**
 * Practice question bank (original questions about public cloud concepts).
 * The answer key lives in ./answerKey.ts and is only read by the grading service.
 * In production it is stored in a table learners cannot read (see supabase/migrations).
 */
const o = (...t: string[]) => t.map((text, i) => ({ id: 'ABCDEF'[i], text }));

export const QUESTIONS: Question[] = [
  {
    id: 'Q101', domain: 'EC2', type: 'single', marks: 2, difficulty: 'Easy',
    text: 'A batch workload runs for 3 hours every night, can be interrupted and restarted at any time, and must be as cheap as possible. Which EC2 purchasing option fits best?',
    options: o('On-Demand Instances', 'Spot Instances', 'Dedicated Hosts', 'Reserved Instances with a 3-year term'),
  },
  {
    id: 'Q102', domain: 'EC2', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'An instance must download a configuration script and install packages the first time it boots. Where should this be defined?',
    options: o('In the instance metadata tags', 'In the instance user data', 'In an Elastic IP association', 'In the security group description'),
  },
  {
    id: 'Q103', domain: 'EC2', type: 'multi', marks: 3, difficulty: 'Medium', selectCount: 2,
    text: 'A web tier must keep running if one Availability Zone fails, and scale out during traffic peaks. Which TWO components are required?',
    options: o('An Auto Scaling group spanning at least two Availability Zones', 'A placement group of type cluster', 'A load balancer that distributes traffic across the Availability Zones', 'A single larger instance type', 'An instance store volume'),
  },
  {
    id: 'Q104', domain: 'EC2', type: 'single', marks: 2, difficulty: 'Hard',
    text: 'Review the launch template snippet below. What happens to the root volume when the instance is terminated?',
    code: { lang: 'json', body: `{
  "BlockDeviceMappings": [{
    "DeviceName": "/dev/xvda",
    "Ebs": {
      "VolumeSize": 50,
      "VolumeType": "gp3",
      "DeleteOnTermination": false
    }
  }]
}` },
    options: o('The volume is deleted with the instance', 'The volume is kept and remains in the available state', 'The volume is converted to a snapshot automatically', 'Termination fails until the volume is detached'),
  },
  {
    id: 'Q105', domain: 'S3', type: 'single', marks: 2, difficulty: 'Easy',
    text: 'Which storage class is the most cost-effective for objects that are accessed less than once a year and can tolerate retrieval times of up to 12 hours?',
    options: o('S3 Standard', 'S3 Standard-Infrequent Access', 'S3 Glacier Deep Archive', 'S3 One Zone-Infrequent Access'),
  },
  {
    id: 'Q106', domain: 'S3', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'A team must be able to recover objects that are accidentally overwritten or deleted in a bucket. What should be enabled?',
    options: o('Transfer Acceleration', 'Versioning', 'Static website hosting', 'Requester Pays'),
  },
  {
    id: 'Q107', domain: 'S3', type: 'multi', marks: 3, difficulty: 'Hard', selectCount: 2,
    text: 'The bucket policy below is attached to a bucket. Which TWO statements are true?',
    code: { lang: 'json', body: `{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Deny",
    "Principal": "*",
    "Action": "s3:*",
    "Resource": ["arn:aws:s3:::reports-bucket", "arn:aws:s3:::reports-bucket/*"],
    "Condition": { "Bool": { "aws:SecureTransport": "false" } }
  }]
}` },
    options: o('Requests made over plain HTTP are denied', 'The policy grants public read access to all objects', 'Requests over HTTPS are still subject to other policies that allow or deny them', 'The policy encrypts all new objects with SSE-KMS', 'The policy only applies to the bucket owner'),
  },
  {
    id: 'Q108', domain: 'S3', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'Log files must move to a cheaper storage class after 30 days and be deleted after 365 days, without any custom code. What should be used?',
    options: o('S3 Lifecycle rules', 'S3 Event Notifications with Lambda', 'S3 Object Lock', 'Cross-Region Replication'),
  },
  {
    id: 'Q109', domain: 'IAM', type: 'single', marks: 2, difficulty: 'Easy',
    text: 'An application on an EC2 instance needs to read from a DynamoDB table. What is the most secure way to give it credentials?',
    options: o('Store an access key in the application config file', 'Attach an IAM role to the instance through an instance profile', 'Use the root user access keys', 'Embed credentials in the AMI'),
  },
  {
    id: 'Q110', domain: 'IAM', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'An identity-based policy allows s3:DeleteObject, and a permissions boundary attached to the same user does not include it. What is the result?',
    options: o('The delete is allowed because an identity policy allows it', 'The delete is denied because the action is outside the permissions boundary', 'The delete is allowed only from the console', 'The result depends on the bucket region'),
  },
  {
    id: 'Q111', domain: 'IAM', type: 'multi', marks: 3, difficulty: 'Medium', selectCount: 2,
    text: 'Which TWO practices are recommended for protecting the root user of an account?',
    options: o('Enable multi-factor authentication', 'Use the root user for daily administration', 'Avoid creating access keys for the root user', 'Share the root password with the operations team', 'Disable CloudTrail to reduce noise'),
  },
  {
    id: 'Q112', domain: 'IAM', type: 'single', marks: 2, difficulty: 'Hard',
    text: 'Which policy element lets a role in Account B be assumed by users in Account A?',
    options: o('A trust policy on the role naming Account A as principal', 'An inline policy on the users in Account B', 'An S3 bucket policy in Account A', 'A service control policy that allows iam:PassRole'),
  },
  {
    id: 'Q113', domain: 'VPC', type: 'single', marks: 2, difficulty: 'Easy',
    text: 'Instances in a private subnet need outbound internet access for software updates but must not accept inbound connections from the internet. What should be added?',
    options: o('An internet gateway route in the private subnet', 'A NAT gateway in a public subnet and a route to it', 'An Elastic IP on each private instance', 'A VPC peering connection'),
  },
  {
    id: 'Q114', domain: 'VPC', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'Which statement correctly compares security groups and network ACLs?',
    options: o('Security groups are stateless; network ACLs are stateful', 'Security groups are stateful and support allow rules only; network ACLs are stateless and support allow and deny rules', 'Both support deny rules and are evaluated in number order', 'Network ACLs are attached to instances; security groups to subnets'),
  },
  {
    id: 'Q115', domain: 'VPC', type: 'multi', marks: 3, difficulty: 'Hard', selectCount: 2,
    text: 'A Lambda function in a VPC must read objects from S3 privately, without traversing the internet. Which TWO options achieve this?',
    options: o('A gateway VPC endpoint for S3 with a route table entry', 'An interface VPC endpoint for S3', 'An internet gateway attached to the VPC', 'A Direct Connect public virtual interface', 'Moving the function to a public subnet'),
  },
  {
    id: 'Q116', domain: 'Lambda', type: 'single', marks: 2, difficulty: 'Easy',
    text: 'What is the maximum execution timeout that can be configured for a single Lambda invocation?',
    options: o('5 minutes', '15 minutes', '60 minutes', 'There is no limit'),
  },
  {
    id: 'Q117', domain: 'Lambda', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'The handler below is invoked thousands of times per minute and is slow on every call. What change improves performance most?',
    code: { lang: 'python', body: `import boto3

def handler(event, context):
    client = boto3.client("dynamodb")   # created on every call
    item = client.get_item(
        TableName="orders",
        Key={"id": {"S": event["id"]}}
    )
    return item.get("Item")` },
    options: o('Increase the timeout to 15 minutes', 'Create the client outside the handler so it is reused across invocations', 'Use a larger deployment package', 'Disable concurrency'),
  },
  {
    id: 'Q118', domain: 'Lambda', type: 'multi', marks: 3, difficulty: 'Medium', selectCount: 2,
    text: 'Which TWO services can invoke a Lambda function directly as an event source?',
    options: o('Amazon S3 event notifications', 'Amazon SQS', 'An EBS volume', 'A NAT gateway', 'A security group'),
  },
  {
    id: 'Q119', domain: 'CloudWatch', type: 'single', marks: 2, difficulty: 'Easy',
    text: 'Which feature notifies the operations team when average CPU utilisation stays above 80% for 10 minutes?',
    options: o('A CloudWatch alarm with an SNS action', 'A CloudWatch Logs subscription filter', 'AWS Config rule', 'A VPC Flow Log'),
  },
  {
    id: 'Q120', domain: 'CloudWatch', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'Memory utilisation of EC2 instances must be monitored. Why is it missing from the default metrics?',
    options: o('Memory is an OS-level metric and needs the CloudWatch agent', 'It is only available with detailed monitoring', 'It is only available for Windows instances', 'It must be requested from support'),
  },
  {
    id: 'Q121', domain: 'CloudWatch', type: 'single', marks: 2, difficulty: 'Hard',
    text: 'An application writes JSON logs. The team wants a metric counting log lines where "level" is "ERROR". What is the simplest approach?',
    code: { lang: 'json', body: `{"ts":"2026-12-15T10:02:11Z","level":"ERROR","msg":"payment timeout","orderId":"A-4417"}` },
    options: o('Create a metric filter on the log group', 'Export logs to S3 and query them nightly', 'Install a third-party agent', 'Enable detailed monitoring'),
  },
  {
    id: 'Q122', domain: 'RDS', type: 'single', marks: 2, difficulty: 'Easy',
    text: 'A production database must fail over automatically to a standby in another Availability Zone. Which RDS feature provides this?',
    options: o('Read replicas', 'Multi-AZ deployment', 'Automated backups', 'Performance Insights'),
  },
  {
    id: 'Q123', domain: 'RDS', type: 'multi', marks: 3, difficulty: 'Medium', selectCount: 2,
    text: 'A reporting workload is slowing down the primary database. Which TWO actions reduce load on the primary?',
    options: o('Create a read replica and point reports to it', 'Cache frequent query results with an in-memory cache', 'Disable automated backups', 'Move the database to a public subnet', 'Reduce the storage size'),
  },
  {
    id: 'Q124', domain: 'ELB', type: 'single', marks: 2, difficulty: 'Medium',
    text: 'Requests to /api/* must go to one target group and /images/* to another. Which load balancer supports this?',
    options: o('Network Load Balancer', 'Application Load Balancer with path-based routing rules', 'Classic Load Balancer', 'Gateway Load Balancer'),
  },
  {
    id: 'Q125', domain: 'ELB', type: 'single', marks: 2, difficulty: 'Hard',
    text: 'A gaming service needs ultra-low latency TCP/UDP load balancing and a static IP address per Availability Zone. Which option fits?',
    options: o('Application Load Balancer', 'Network Load Balancer', 'Classic Load Balancer', 'Amazon CloudFront'),
  },
  {
    id: 'Q126', domain: 'ELB', type: 'multi', marks: 3, difficulty: 'Medium', selectCount: 2,
    text: 'Targets behind a load balancer are marked unhealthy, although the application works. Which TWO causes are most likely?',
    options: o('The security group of the targets does not allow traffic from the load balancer', 'The health check path returns a non-2xx status', 'The load balancer has cross-zone load balancing enabled', 'The targets use gp3 volumes', 'CloudWatch detailed monitoring is off'),
  },
];

export const QUESTION_BY_ID: Record<string, Question> = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));
