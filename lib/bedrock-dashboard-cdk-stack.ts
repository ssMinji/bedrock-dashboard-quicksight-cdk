import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as glue from 'aws-cdk-lib/aws-glue';
import * as athena from 'aws-cdk-lib/aws-athena';
import * as quicksight from 'aws-cdk-lib/aws-quicksight';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cr from 'aws-cdk-lib/custom-resources';

export interface BedrockDashboardStackProps extends cdk.StackProps {
  /**
   * QuickSight 사용자 ARN (예: arn:aws:quicksight:us-east-1:123456789012:user/default/username)
   */
  quickSightUserArn: string;

  /**
   * QuickSight 사용자 이름
   */
  quickSightUserName: string;
}

export class BedrockDashboardCdkStack extends cdk.Stack {
  public readonly logBucket: s3.Bucket;
  public readonly athenaResultsBucket: s3.Bucket;
  public readonly glueDatabase: glue.CfnDatabase;

  constructor(scope: Construct, id: string, props: BedrockDashboardStackProps) {
    super(scope, id, props);

    const accountId = cdk.Stack.of(this).account;
    const region = cdk.Stack.of(this).region;

    // ========================================
    // 1. S3 Buckets
    // ========================================

    // Bedrock 로그 저장용 S3 버킷
    this.logBucket = new s3.Bucket(this, 'BedrockLogBucket', {
      bucketName: `bedrock-invocation-logs-${accountId}`,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        {
          expiration: cdk.Duration.days(90),
          transitions: [
            {
              storageClass: s3.StorageClass.INTELLIGENT_TIERING,
              transitionAfter: cdk.Duration.days(30),
            },
          ],
        },
      ],
    });

    // Athena 쿼리 결과 저장용 S3 버킷
    this.athenaResultsBucket = new s3.Bucket(this, 'AthenaResultsBucket', {
      bucketName: `bedrock-athena-results-${accountId}`,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      lifecycleRules: [
        {
          expiration: cdk.Duration.days(7),
        },
      ],
    });

    // ========================================
    // 2. Glue Database (Athena Data Catalog)
    // ========================================

    this.glueDatabase = new glue.CfnDatabase(this, 'BedrockLogsDatabase', {
      catalogId: accountId,
      databaseInput: {
        name: 'bedrock_logs_db',
        description: 'Database for Bedrock API invocation logs',
      },
    });

    // ========================================
    // 3. Glue Tables (Athena External Tables)
    // ========================================

    // bedrock_invocations 테이블
    const invocationsTable = new glue.CfnTable(this, 'BedrockInvocationsTable', {
      catalogId: accountId,
      databaseName: 'bedrock_logs_db',
      tableInput: {
        name: 'bedrock_invocations',
        description: 'Bedrock API invocation logs',
        tableType: 'EXTERNAL_TABLE',
        parameters: {
          'has_encrypted_data': 'false',
          'serialization.encoding': 'utf-8',
        },
        storageDescriptor: {
          location: `s3://${this.logBucket.bucketName}/AWSLogs/${accountId}/BedrockModelInvocationLogs/${region}/`,
          inputFormat: 'org.apache.hadoop.mapred.TextInputFormat',
          outputFormat: 'org.apache.hadoop.hive.ql.io.IgnoreKeyTextOutputFormat',
          serdeInfo: {
            serializationLibrary: 'org.openx.data.jsonserde.JsonSerDe',
            parameters: {
              'ignore.malformed.json': 'true',
            },
          },
          columns: [
            { name: 'schemaType', type: 'string' },
            { name: 'schemaVersion', type: 'string' },
            { name: 'timestamp', type: 'string' },
            { name: 'accountId', type: 'string' },
            { name: 'region', type: 'string' },
            { name: 'requestId', type: 'string' },
            { name: 'operation', type: 'string' },
            { name: 'modelId', type: 'string' },
            { name: 'inferenceRegion', type: 'string' },
            { name: 'errorCode', type: 'string' },
            { name: 'identity', type: 'struct<arn:string>' },
            { name: 'input', type: 'struct<inputContentType:string,inputBodyJson:string,inputTokenCount:int>' },
            { name: 'output', type: 'struct<outputContentType:string,outputBodyJson:string,outputTokenCount:int>' },
          ],
        },
      },
    });
    invocationsTable.addDependency(this.glueDatabase);

    // bedrock_messages 테이블 (대화 내용용)
    const messagesTable = new glue.CfnTable(this, 'BedrockMessagesTable', {
      catalogId: accountId,
      databaseName: 'bedrock_logs_db',
      tableInput: {
        name: 'bedrock_messages',
        description: 'Bedrock conversation messages',
        tableType: 'EXTERNAL_TABLE',
        parameters: {
          'has_encrypted_data': 'false',
        },
        storageDescriptor: {
          location: `s3://${this.logBucket.bucketName}/AWSLogs/${accountId}/BedrockModelInvocationLogs/${region}/`,
          inputFormat: 'org.apache.hadoop.mapred.TextInputFormat',
          outputFormat: 'org.apache.hadoop.hive.ql.io.IgnoreKeyTextOutputFormat',
          serdeInfo: {
            serializationLibrary: 'org.openx.data.jsonserde.JsonSerDe',
            parameters: {
              'ignore.malformed.json': 'true',
            },
          },
          columns: [
            { name: 'messages', type: 'array<struct<role:string,content:string>>' },
            { name: 'system', type: 'array<struct<type:string,text:string>>' },
            { name: 'max_tokens', type: 'int' },
            { name: 'anthropic_version', type: 'string' },
          ],
        },
      },
    });
    messagesTable.addDependency(this.glueDatabase);

    // ========================================
    // 4. Athena Workgroup
    // ========================================

    const athenaWorkgroup = new athena.CfnWorkGroup(this, 'BedrockAthenaWorkgroup', {
      name: 'bedrock-analytics-workgroup',
      description: 'Workgroup for Bedrock analytics queries',
      recursiveDeleteOption: true,
      workGroupConfiguration: {
        resultConfiguration: {
          outputLocation: `s3://${this.athenaResultsBucket.bucketName}/results/`,
        },
        enforceWorkGroupConfiguration: true,
        publishCloudWatchMetricsEnabled: true,
        bytesScannedCutoffPerQuery: 10737418240, // 10GB
      },
    });

    // ========================================
    // 5. Athena Named Queries (Views as SQL)
    // ========================================

    // bedrock_analytics 뷰 생성 쿼리
    const analyticsViewQuery = new athena.CfnNamedQuery(this, 'AnalyticsViewQuery', {
      database: 'bedrock_logs_db',
      workGroup: athenaWorkgroup.name,
      name: 'create_bedrock_analytics_view',
      description: 'Creates the bedrock_analytics view with cost calculations',
      queryString: `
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
      `,
    });
    analyticsViewQuery.addDependency(invocationsTable);

    // conversation_view 뷰 생성 쿼리
    const conversationViewQuery = new athena.CfnNamedQuery(this, 'ConversationViewQuery', {
      database: 'bedrock_logs_db',
      workGroup: athenaWorkgroup.name,
      name: 'create_conversation_view',
      description: 'Creates the conversation_view for chat history',
      queryString: `
CREATE OR REPLACE VIEW bedrock_logs_db.conversation_view AS
WITH parsed_messages AS (
  SELECT
    "$path" as file_path,
    regexp_extract("$path", '.*/(\\d{4})/(\\d{2})/(\\d{2})/(\\d{2})/.*', 1) as log_year,
    regexp_extract("$path", '.*/(\\d{4})/(\\d{2})/(\\d{2})/(\\d{2})/.*', 2) as log_month,
    regexp_extract("$path", '.*/(\\d{4})/(\\d{2})/(\\d{2})/(\\d{2})/.*', 3) as log_day,
    regexp_extract("$path", '.*/(\\d{4})/(\\d{2})/(\\d{2})/(\\d{2})/.*', 4) as log_hour,
    idx as message_order,
    msg.role,
    CASE
      WHEN json_array_length(json_parse(msg.content)) >= 4 THEN json_extract_scalar(json_parse(msg.content), '$[3].text')
      WHEN json_array_length(json_parse(msg.content)) >= 3 THEN json_extract_scalar(json_parse(msg.content), '$[2].text')
      WHEN json_array_length(json_parse(msg.content)) >= 2 THEN json_extract_scalar(json_parse(msg.content), '$[1].text')
      ELSE json_extract_scalar(json_parse(msg.content), '$[0].text')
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
      `,
    });
    conversationViewQuery.addDependency(messagesTable);

    // ========================================
    // 6. Custom Resource: Bedrock Model Invocation Logging 설정
    // ========================================

    const bedrockLoggingRole = new iam.Role(this, 'BedrockLoggingConfigRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
      ],
      inlinePolicies: {
        BedrockLoggingPolicy: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              actions: [
                'bedrock:PutModelInvocationLoggingConfiguration',
                'bedrock:GetModelInvocationLoggingConfiguration',
              ],
              resources: ['*'],
            }),
            new iam.PolicyStatement({
              actions: ['s3:PutObject', 's3:GetBucketLocation'],
              resources: [
                this.logBucket.bucketArn,
                `${this.logBucket.bucketArn}/*`,
              ],
            }),
          ],
        }),
      },
    });

    const bedrockLoggingConfig = new cr.AwsCustomResource(this, 'BedrockLoggingConfig', {
      onCreate: {
        service: 'Bedrock',
        action: 'putModelInvocationLoggingConfiguration',
        parameters: {
          loggingConfig: {
            s3Config: {
              bucketName: this.logBucket.bucketName,
              keyPrefix: `AWSLogs/${accountId}/BedrockModelInvocationLogs`,
            },
            textDataDeliveryEnabled: true,
            imageDataDeliveryEnabled: false,
            embeddingDataDeliveryEnabled: false,
          },
        },
        physicalResourceId: cr.PhysicalResourceId.of('bedrock-logging-config'),
      },
      onUpdate: {
        service: 'Bedrock',
        action: 'putModelInvocationLoggingConfiguration',
        parameters: {
          loggingConfig: {
            s3Config: {
              bucketName: this.logBucket.bucketName,
              keyPrefix: `AWSLogs/${accountId}/BedrockModelInvocationLogs`,
            },
            textDataDeliveryEnabled: true,
            imageDataDeliveryEnabled: false,
            embeddingDataDeliveryEnabled: false,
          },
        },
        physicalResourceId: cr.PhysicalResourceId.of('bedrock-logging-config'),
      },
      role: bedrockLoggingRole,
      policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
        resources: cr.AwsCustomResourcePolicy.ANY_RESOURCE,
      }),
    });

    // ========================================
    // 7. QuickSight Data Source
    // ========================================

    const quickSightDataSource = new quicksight.CfnDataSource(this, 'BedrockAthenaDataSource', {
      awsAccountId: accountId,
      dataSourceId: 'bedrock-athena-datasource',
      name: 'Bedrock Athena Data Source',
      type: 'ATHENA',
      dataSourceParameters: {
        athenaParameters: {
          workGroup: athenaWorkgroup.name,
        },
      },
      permissions: [
        {
          principal: props.quickSightUserArn,
          actions: [
            'quicksight:DescribeDataSource',
            'quicksight:DescribeDataSourcePermissions',
            'quicksight:PassDataSource',
            'quicksight:UpdateDataSource',
            'quicksight:DeleteDataSource',
            'quicksight:UpdateDataSourcePermissions',
          ],
        },
      ],
    });
    quickSightDataSource.addDependency(athenaWorkgroup);

    // ========================================
    // 8. QuickSight Datasets
    // ========================================

    // Analytics Dataset
    const analyticsDataset = new quicksight.CfnDataSet(this, 'BedrockAnalyticsDataset', {
      awsAccountId: accountId,
      dataSetId: 'bedrock-analytics-dataset',
      name: 'Bedrock Analytics',
      importMode: 'SPICE',
      physicalTableMap: {
        'analytics-table': {
          customSql: {
            dataSourceArn: quickSightDataSource.attrArn,
            name: 'bedrock_analytics',
            sqlQuery: 'SELECT * FROM bedrock_logs_db.bedrock_analytics',
            columns: [
              { name: 'timestamp', type: 'STRING' },
              { name: 'event_time', type: 'DATETIME' },
              { name: 'event_date', type: 'DATETIME' },
              { name: 'event_hour', type: 'INTEGER' },
              { name: 'day_of_week', type: 'INTEGER' },
              { name: 'accountId', type: 'STRING' },
              { name: 'region', type: 'STRING' },
              { name: 'requestId', type: 'STRING' },
              { name: 'operation', type: 'STRING' },
              { name: 'modelId', type: 'STRING' },
              { name: 'inferenceRegion', type: 'STRING' },
              { name: 'errorCode', type: 'STRING' },
              { name: 'user_arn', type: 'STRING' },
              { name: 'input_tokens', type: 'INTEGER' },
              { name: 'output_tokens', type: 'INTEGER' },
              { name: 'total_tokens', type: 'INTEGER' },
              { name: 'estimated_cost_usd', type: 'DECIMAL' },
              { name: 'model_family', type: 'STRING' },
              { name: 'status', type: 'STRING' },
            ],
          },
        },
      },
      permissions: [
        {
          principal: props.quickSightUserArn,
          actions: [
            'quicksight:DescribeDataSet',
            'quicksight:DescribeDataSetPermissions',
            'quicksight:PassDataSet',
            'quicksight:DescribeIngestion',
            'quicksight:ListIngestions',
            'quicksight:UpdateDataSet',
            'quicksight:DeleteDataSet',
            'quicksight:CreateIngestion',
            'quicksight:CancelIngestion',
            'quicksight:UpdateDataSetPermissions',
          ],
        },
      ],
    });
    analyticsDataset.addDependency(quickSightDataSource);

    // Invocations Dataset
    const invocationsDataset = new quicksight.CfnDataSet(this, 'BedrockInvocationsDataset', {
      awsAccountId: accountId,
      dataSetId: 'bedrock-invocations-dataset',
      name: 'Bedrock Invocations',
      importMode: 'SPICE',
      physicalTableMap: {
        'invocations-table': {
          customSql: {
            dataSourceArn: quickSightDataSource.attrArn,
            name: 'bedrock_invocations',
            sqlQuery: `SELECT timestamp, accountId, region, requestId, operation, modelId, inferenceRegion, errorCode, identity.arn as user_arn, input.inputTokenCount as input_tokens, output.outputTokenCount as output_tokens FROM bedrock_logs_db.bedrock_invocations WHERE schemaType = 'ModelInvocationLog'`,
            columns: [
              { name: 'timestamp', type: 'STRING' },
              { name: 'accountId', type: 'STRING' },
              { name: 'region', type: 'STRING' },
              { name: 'requestId', type: 'STRING' },
              { name: 'operation', type: 'STRING' },
              { name: 'modelId', type: 'STRING' },
              { name: 'inferenceRegion', type: 'STRING' },
              { name: 'errorCode', type: 'STRING' },
              { name: 'user_arn', type: 'STRING' },
              { name: 'input_tokens', type: 'INTEGER' },
              { name: 'output_tokens', type: 'INTEGER' },
            ],
          },
        },
      },
      permissions: [
        {
          principal: props.quickSightUserArn,
          actions: [
            'quicksight:DescribeDataSet',
            'quicksight:DescribeDataSetPermissions',
            'quicksight:PassDataSet',
            'quicksight:DescribeIngestion',
            'quicksight:ListIngestions',
            'quicksight:UpdateDataSet',
            'quicksight:DeleteDataSet',
            'quicksight:CreateIngestion',
            'quicksight:CancelIngestion',
            'quicksight:UpdateDataSetPermissions',
          ],
        },
      ],
    });
    invocationsDataset.addDependency(quickSightDataSource);

    // Conversations Dataset
    const conversationsDataset = new quicksight.CfnDataSet(this, 'BedrockConversationsDataset', {
      awsAccountId: accountId,
      dataSetId: 'bedrock-conversations-dataset',
      name: 'Bedrock Conversations',
      importMode: 'SPICE',
      physicalTableMap: {
        'conversations-table': {
          customSql: {
            dataSourceArn: quickSightDataSource.attrArn,
            name: 'conversation_view',
            sqlQuery: 'SELECT * FROM bedrock_logs_db.conversation_view',
            columns: [
              { name: 'file_path', type: 'STRING' },
              { name: 'message_order', type: 'INTEGER' },
              { name: 'role', type: 'STRING' },
              { name: 'message_text', type: 'STRING' },
            ],
          },
        },
      },
      permissions: [
        {
          principal: props.quickSightUserArn,
          actions: [
            'quicksight:DescribeDataSet',
            'quicksight:DescribeDataSetPermissions',
            'quicksight:PassDataSet',
            'quicksight:DescribeIngestion',
            'quicksight:ListIngestions',
            'quicksight:UpdateDataSet',
            'quicksight:DeleteDataSet',
            'quicksight:CreateIngestion',
            'quicksight:CancelIngestion',
            'quicksight:UpdateDataSetPermissions',
          ],
        },
      ],
    });
    conversationsDataset.addDependency(quickSightDataSource);

    // ========================================
    // 9. QuickSight SPICE Refresh Schedules
    // ========================================

    const scheduleTimezone = 'Asia/Seoul';

    new quicksight.CfnRefreshSchedule(this, 'AnalyticsRefreshSchedule', {
      awsAccountId: accountId,
      dataSetId: analyticsDataset.dataSetId!,
      schedule: {
        scheduleId: 'analytics-hourly-refresh',
        refreshType: 'FULL_REFRESH',
        scheduleFrequency: {
          interval: 'HOURLY',
        },
        startAfterDateTime: new Date().toISOString(),
      },
    });

    new quicksight.CfnRefreshSchedule(this, 'InvocationsRefreshSchedule', {
      awsAccountId: accountId,
      dataSetId: invocationsDataset.dataSetId!,
      schedule: {
        scheduleId: 'invocations-hourly-refresh',
        refreshType: 'FULL_REFRESH',
        scheduleFrequency: {
          interval: 'HOURLY',
        },
        startAfterDateTime: new Date().toISOString(),
      },
    });

    new quicksight.CfnRefreshSchedule(this, 'ConversationsRefreshSchedule', {
      awsAccountId: accountId,
      dataSetId: conversationsDataset.dataSetId!,
      schedule: {
        scheduleId: 'conversations-hourly-refresh',
        refreshType: 'FULL_REFRESH',
        scheduleFrequency: {
          interval: 'HOURLY',
        },
        startAfterDateTime: new Date().toISOString(),
      },
    });

    // ========================================
    // Outputs
    // ========================================

    new cdk.CfnOutput(this, 'LogBucketName', {
      value: this.logBucket.bucketName,
      description: 'S3 bucket for Bedrock invocation logs',
    });

    new cdk.CfnOutput(this, 'AthenaResultsBucketName', {
      value: this.athenaResultsBucket.bucketName,
      description: 'S3 bucket for Athena query results',
    });

    new cdk.CfnOutput(this, 'GlueDatabaseName', {
      value: 'bedrock_logs_db',
      description: 'Glue database name for Athena queries',
    });

    new cdk.CfnOutput(this, 'AthenaWorkgroupName', {
      value: athenaWorkgroup.name!,
      description: 'Athena workgroup name',
    });

    new cdk.CfnOutput(this, 'QuickSightDataSourceId', {
      value: quickSightDataSource.dataSourceId!,
      description: 'QuickSight Athena data source ID',
    });

    new cdk.CfnOutput(this, 'PostDeploymentInstructions', {
      value: `
After deployment:
1. Run the named queries in Athena to create views (create_bedrock_analytics_view, create_conversation_view)
2. Trigger initial SPICE refresh for each dataset
3. Create QuickSight Analysis and Dashboard using the datasets
      `,
      description: 'Post-deployment instructions',
    });
  }
}
