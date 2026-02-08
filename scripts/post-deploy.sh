#!/bin/bash
# Post-deployment script: Create Athena views and trigger SPICE refresh
# Usage: ./scripts/post-deploy.sh <AWS_PROFILE> <REGION>

set -e

AWS_PROFILE=${1:-default}
AWS_REGION=${2:-us-east-1}

echo "=== Bedrock Dashboard Post-Deployment Setup ==="
echo "Profile: $AWS_PROFILE"
echo "Region: $AWS_REGION"
echo ""

# Get AWS Account ID
ACCOUNT_ID=$(aws sts get-caller-identity --profile $AWS_PROFILE --query Account --output text)
echo "Account ID: $ACCOUNT_ID"
echo ""

# Get workgroup name
WORKGROUP="bedrock-analytics-workgroup"

echo "1. Creating bedrock_analytics view..."
QUERY_ID=$(aws athena start-query-execution \
  --query-string "$(aws athena get-named-query \
    --named-query-id $(aws athena list-named-queries --work-group $WORKGROUP --profile $AWS_PROFILE --region $AWS_REGION --query 'NamedQueryIds[0]' --output text) \
    --profile $AWS_PROFILE --region $AWS_REGION --query 'NamedQuery.QueryString' --output text 2>/dev/null || echo 'SELECT 1')" \
  --work-group $WORKGROUP \
  --query-execution-context Database=bedrock_logs_db \
  --profile $AWS_PROFILE --region $AWS_REGION \
  --query 'QueryExecutionId' --output text 2>/dev/null || true)

# Alternative: Run the analytics view creation directly
aws athena start-query-execution \
  --query-string "
CREATE OR REPLACE VIEW bedrock_logs_db.bedrock_analytics AS
SELECT
  timestamp,
  cast(from_iso8601_timestamp(timestamp) AS timestamp) AS event_time,
  cast(date(from_iso8601_timestamp(timestamp)) AS date) AS event_date,
  hour(from_iso8601_timestamp(timestamp)) AS event_hour,
  day_of_week(from_iso8601_timestamp(timestamp)) AS day_of_week,
  accountId,
  region,
  requestId,
  operation,
  modelId,
  inferenceRegion,
  errorCode,
  identity.arn AS user_arn,
  COALESCE(input.inputTokenCount, 0) AS input_tokens,
  COALESCE(output.outputTokenCount, 0) AS output_tokens,
  COALESCE(input.inputTokenCount, 0) + COALESCE(output.outputTokenCount, 0) AS total_tokens,
  CASE
    WHEN modelId LIKE '%claude-opus-4%' THEN
      (COALESCE(input.inputTokenCount, 0) * 15.0 / 1000000) +
      (COALESCE(output.outputTokenCount, 0) * 75.0 / 1000000)
    WHEN modelId LIKE '%claude-sonnet%' THEN
      (COALESCE(input.inputTokenCount, 0) * 3.0 / 1000000) +
      (COALESCE(output.outputTokenCount, 0) * 15.0 / 1000000)
    WHEN modelId LIKE '%claude-haiku%' THEN
      (COALESCE(input.inputTokenCount, 0) * 0.25 / 1000000) +
      (COALESCE(output.outputTokenCount, 0) * 1.25 / 1000000)
    WHEN modelId LIKE '%titan%' THEN
      (COALESCE(input.inputTokenCount, 0) * 0.3 / 1000000) +
      (COALESCE(output.outputTokenCount, 0) * 0.4 / 1000000)
    ELSE
      (COALESCE(input.inputTokenCount, 0) * 1.0 / 1000000) +
      (COALESCE(output.outputTokenCount, 0) * 2.0 / 1000000)
  END AS estimated_cost_usd,
  CASE
    WHEN modelId LIKE '%opus%' THEN 'Opus'
    WHEN modelId LIKE '%sonnet%' THEN 'Sonnet'
    WHEN modelId LIKE '%haiku%' THEN 'Haiku'
    WHEN modelId LIKE '%titan%' THEN 'Titan'
    WHEN modelId LIKE '%llama%' THEN 'Llama'
    WHEN modelId LIKE '%mistral%' THEN 'Mistral'
    ELSE 'Other'
  END AS model_family,
  CASE
    WHEN errorCode IS NULL OR errorCode = '' THEN 'Success'
    ELSE 'Error'
  END AS status
FROM bedrock_logs_db.bedrock_invocations
WHERE timestamp IS NOT NULL
  AND timestamp LIKE '20%'
  AND schemaType = 'ModelInvocationLog'
" \
  --work-group $WORKGROUP \
  --query-execution-context Database=bedrock_logs_db \
  --profile $AWS_PROFILE --region $AWS_REGION > /dev/null

echo "   View creation query submitted."
sleep 5

echo ""
echo "2. Creating conversation_view..."
aws athena start-query-execution \
  --query-string "
CREATE OR REPLACE VIEW bedrock_logs_db.conversation_view AS
WITH parsed_messages AS (
  SELECT
    \"\\\$path\" as file_path,
    regexp_extract(\"\\\$path\", '.*/(\\\\d{4})/(\\\\d{2})/(\\\\d{2})/(\\\\d{2})/.*', 1) as log_year,
    regexp_extract(\"\\\$path\", '.*/(\\\\d{4})/(\\\\d{2})/(\\\\d{2})/(\\\\d{2})/.*', 2) as log_month,
    regexp_extract(\"\\\$path\", '.*/(\\\\d{4})/(\\\\d{2})/(\\\\d{2})/(\\\\d{2})/.*', 3) as log_day,
    regexp_extract(\"\\\$path\", '.*/(\\\\d{4})/(\\\\d{2})/(\\\\d{2})/(\\\\d{2})/.*', 4) as log_hour,
    idx as message_order,
    msg.role,
    CASE
      WHEN json_array_length(json_parse(msg.content)) >= 4 THEN json_extract_scalar(json_parse(msg.content), '\$[3].text')
      WHEN json_array_length(json_parse(msg.content)) >= 3 THEN json_extract_scalar(json_parse(msg.content), '\$[2].text')
      WHEN json_array_length(json_parse(msg.content)) >= 2 THEN json_extract_scalar(json_parse(msg.content), '\$[1].text')
      ELSE json_extract_scalar(json_parse(msg.content), '\$[0].text')
    END as message_text
  FROM bedrock_logs_db.bedrock_messages
  CROSS JOIN UNNEST(messages) WITH ORDINALITY AS t(msg, idx)
  WHERE msg.role IN ('user', 'assistant')
    AND msg.content NOT LIKE '%tool_result%'
    AND msg.content NOT LIKE '%tool_use%'
),
deduped AS (
  SELECT
    role,
    message_text,
    MIN(file_path) as file_path,
    MIN(message_order) as message_order
  FROM parsed_messages
  WHERE message_text IS NOT NULL
    AND message_text != ''
    AND message_text NOT LIKE '%<system-reminder>%'
    AND message_text NOT LIKE '%SUGGESTION MODE%'
    AND length(message_text) > 5
  GROUP BY role, message_text
)
SELECT file_path, message_order, role, message_text
FROM deduped
" \
  --work-group $WORKGROUP \
  --query-execution-context Database=bedrock_logs_db \
  --profile $AWS_PROFILE --region $AWS_REGION > /dev/null

echo "   View creation query submitted."
sleep 5

echo ""
echo "3. Triggering SPICE refresh for datasets..."

# Refresh analytics dataset
aws quicksight create-ingestion \
  --aws-account-id $ACCOUNT_ID \
  --data-set-id bedrock-analytics-dataset \
  --ingestion-id "initial-$(date +%s)" \
  --profile $AWS_PROFILE --region $AWS_REGION > /dev/null 2>&1 || echo "   Analytics dataset refresh skipped (may already be refreshing)"

# Refresh invocations dataset
aws quicksight create-ingestion \
  --aws-account-id $ACCOUNT_ID \
  --data-set-id bedrock-invocations-dataset \
  --ingestion-id "initial-$(date +%s)" \
  --profile $AWS_PROFILE --region $AWS_REGION > /dev/null 2>&1 || echo "   Invocations dataset refresh skipped"

# Refresh conversations dataset
aws quicksight create-ingestion \
  --aws-account-id $ACCOUNT_ID \
  --data-set-id bedrock-conversations-dataset \
  --ingestion-id "initial-$(date +%s)" \
  --profile $AWS_PROFILE --region $AWS_REGION > /dev/null 2>&1 || echo "   Conversations dataset refresh skipped"

echo "   SPICE refresh triggered for all datasets."

echo ""
echo "=== Setup Complete ==="
echo ""
echo "Next steps:"
echo "1. Wait a few minutes for SPICE refresh to complete"
echo "2. Go to QuickSight console and create a new Analysis"
echo "3. Add the three datasets and create your dashboard"
echo ""
echo "QuickSight Console: https://${AWS_REGION}.quicksight.aws.amazon.com/"
