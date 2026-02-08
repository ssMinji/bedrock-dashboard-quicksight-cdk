"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BedrockDashboardCdkStack = void 0;
const cdk = __importStar(require("aws-cdk-lib"));
const s3 = __importStar(require("aws-cdk-lib/aws-s3"));
const glue = __importStar(require("aws-cdk-lib/aws-glue"));
const athena = __importStar(require("aws-cdk-lib/aws-athena"));
const quicksight = __importStar(require("aws-cdk-lib/aws-quicksight"));
const iam = __importStar(require("aws-cdk-lib/aws-iam"));
const cr = __importStar(require("aws-cdk-lib/custom-resources"));
class BedrockDashboardCdkStack extends cdk.Stack {
    logBucket;
    athenaResultsBucket;
    glueDatabase;
    constructor(scope, id, props) {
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
            dataSetId: analyticsDataset.dataSetId,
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
            dataSetId: invocationsDataset.dataSetId,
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
            dataSetId: conversationsDataset.dataSetId,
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
            value: athenaWorkgroup.name,
            description: 'Athena workgroup name',
        });
        new cdk.CfnOutput(this, 'QuickSightDataSourceId', {
            value: quickSightDataSource.dataSourceId,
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
exports.BedrockDashboardCdkStack = BedrockDashboardCdkStack;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiYmVkcm9jay1kYXNoYm9hcmQtY2RrLXN0YWNrLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsiYmVkcm9jay1kYXNoYm9hcmQtY2RrLXN0YWNrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7O0FBQUEsaURBQW1DO0FBRW5DLHVEQUF5QztBQUN6QywyREFBNkM7QUFDN0MsK0RBQWlEO0FBQ2pELHVFQUF5RDtBQUN6RCx5REFBMkM7QUFDM0MsaUVBQW1EO0FBY25ELE1BQWEsd0JBQXlCLFNBQVEsR0FBRyxDQUFDLEtBQUs7SUFDckMsU0FBUyxDQUFZO0lBQ3JCLG1CQUFtQixDQUFZO0lBQy9CLFlBQVksQ0FBbUI7SUFFL0MsWUFBWSxLQUFnQixFQUFFLEVBQVUsRUFBRSxLQUFpQztRQUN6RSxLQUFLLENBQUMsS0FBSyxFQUFFLEVBQUUsRUFBRSxLQUFLLENBQUMsQ0FBQztRQUV4QixNQUFNLFNBQVMsR0FBRyxHQUFHLENBQUMsS0FBSyxDQUFDLEVBQUUsQ0FBQyxJQUFJLENBQUMsQ0FBQyxPQUFPLENBQUM7UUFDN0MsTUFBTSxNQUFNLEdBQUcsR0FBRyxDQUFDLEtBQUssQ0FBQyxFQUFFLENBQUMsSUFBSSxDQUFDLENBQUMsTUFBTSxDQUFDO1FBRXpDLDJDQUEyQztRQUMzQyxnQkFBZ0I7UUFDaEIsMkNBQTJDO1FBRTNDLHVCQUF1QjtRQUN2QixJQUFJLENBQUMsU0FBUyxHQUFHLElBQUksRUFBRSxDQUFDLE1BQU0sQ0FBQyxJQUFJLEVBQUUsa0JBQWtCLEVBQUU7WUFDdkQsVUFBVSxFQUFFLDJCQUEyQixTQUFTLEVBQUU7WUFDbEQsYUFBYSxFQUFFLEdBQUcsQ0FBQyxhQUFhLENBQUMsTUFBTTtZQUN2QyxjQUFjLEVBQUU7Z0JBQ2Q7b0JBQ0UsVUFBVSxFQUFFLEdBQUcsQ0FBQyxRQUFRLENBQUMsSUFBSSxDQUFDLEVBQUUsQ0FBQztvQkFDakMsV0FBVyxFQUFFO3dCQUNYOzRCQUNFLFlBQVksRUFBRSxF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QyxDQUFDO1FBRUgsSUFBSSxHQUFHLENBQUMsU0FBUyxDQUFDLElBQUksRUFBRSxrQkFBa0IsRUFBRTtZQUMxQyxLQUFLLEVBQUUsaUJBQWlCO1lBQ3hCLFdBQVcsRUFBRSx1Q0FBdUM7U0FDckQsQ0FBQyxDQUFDO1FBRUgsSUFBSSxHQUFHLENBQUMsU0FBUyxDQUFDLElBQUksRUFBRSxxQkFBcUIsRUFBRTtZQUM3QyxLQUFLLEVBQUUsZUFBZSxDQUFDLElBQUs7WUFDNUIsV0FBVyxFQUFFLHVCQUF1QjtTQUNyQyxDQUFDLENBQUM7UUFFSCxJQUFJLEdBQUcsQ0FBQyxTQUFTLENBQUMsSUFBSSxFQUFFLHdCQUF3QixFQUFFO1lBQ2hELEtBQUssRUFBRSxvQkFBb0IsQ0FBQyxZQUFhO1lBQ3pDLFdBQVcsRUFBRSxrQ0FBa0M7U0FDaEQsQ0FBQyxDQUFDO1FBRUgsSUFBSSxHQUFHLENBQUMsU0FBUyxDQUFDLElBQUksRUFBRSw0QkFBNEIsRUFBRTtZQUNwRCxLQUFLLEVBQUU7Ozs7O09BS047WUFDRCxXQUFXLEVBQUUsOEJBQThCO1NBQzVDLENBQUMsQ0FBQztJQUNMLENBQUM7Q0FDRjtBQXpsQkQsNERBeWxCQyIsInNvdXJjZXNDb250ZW50IjpbImltcG9ydCAqIGFzIGNkayBmcm9tICdhd3MtY2RrLWxpYic7XG5pbXBvcnQgeyBDb25zdHJ1Y3QgfSBmcm9tICdjb25zdHJ1Y3RzJztcbmltcG9ydCAqIGFzIHMzIGZyb20gJ2F3cy1jZGstbGliL2F3cy1zMyc7XG5pbXBvcnQgKiBhcyBnbHVlIGZyb20gJ2F3cy1jZGstbGliL2F3cy1nbHVlJztcbmltcG9ydCAqIGFzIGF0aGVuYSBmcm9tICdhd3MtY2RrLWxpYi9hd3MtYXRoZW5hJztcbmltcG9ydCAqIGFzIHF1aWNrc2lnaHQgZnJvbSAnYXdzLWNkay1saWIvYXdzLXF1aWNrc2lnaHQnO1xuaW1wb3J0ICogYXMgaWFtIGZyb20gJ2F3cy1jZGstbGliL2F3cy1pYW0nO1xuaW1wb3J0ICogYXMgY3IgZnJvbSAnYXdzLWNkay1saWIvY3VzdG9tLXJlc291cmNlcyc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgQmVkcm9ja0Rhc2hib2FyZFN0YWNrUHJvcHMgZXh0ZW5kcyBjZGsuU3RhY2tQcm9wcyB7XG4gIC8qKlxuICAgKiBRdWlja1NpZ2h0IOyCrOyaqeyekCBBUk4gKOyYiDogYXJuOmF3czpxdWlja3NpZ2h0OnVzLWVhc3QtMToxMjM0NTY3ODkwMTI6dXNlci9kZWZhdWx0L3VzZXJuYW1lKVxuICAgKi9cbiAgcXVpY2tTaWdodFVzZXJBcm46IHN0cmluZztcblxuICAvKipcbiAgICogUXVpY2tTaWdodCDsgqzsmqnsnpAg7J2066aEXG4gICAqL1xuICBxdWlja1NpZ2h0VXNlck5hbWU6IHN0cmluZztcbn1cblxuZXhwb3J0IGNsYXNzIEJlZHJvY2tEYXNoYm9hcmRDZGtTdGFjayBleHRlbmRzIGNkay5TdGFjayB7XG4gIHB1YmxpYyByZWFkb25seSBsb2dCdWNrZXQ6IHMzLkJ1Y2tldDtcbiAgcHVibGljIHJlYWRvbmx5IGF0aGVuYVJlc3VsdHNCdWNrZXQ6IHMzLkJ1Y2tldDtcbiAgcHVibGljIHJlYWRvbmx5IGdsdWVEYXRhYmFzZTogZ2x1ZS5DZm5EYXRhYmFzZTtcblxuICBjb25zdHJ1Y3RvcihzY29wZTogQ29uc3RydWN0LCBpZDogc3RyaW5nLCBwcm9wczogQmVkcm9ja0Rhc2hib2FyZFN0YWNrUHJvcHMpIHtcbiAgICBzdXBlcihzY29wZSwgaWQsIHByb3BzKTtcblxuICAgIGNvbnN0IGFjY291bnRJZCA9IGNkay5TdGFjay5vZih0aGlzKS5hY2NvdW50O1xuICAgIGNvbnN0IHJlZ2lvbiA9IGNkay5TdGFjay5vZih0aGlzKS5yZWdpb247XG5cbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4gICAgLy8gMS4gUzMgQnVja2V0c1xuICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cblxuICAgIC8vIEJlZHJvY2sg66Gc6re4IOyggOyepeyaqSBTMyDrsoTtgrdcbiAgICB0aGlzLmxvZ0J1Y2tldCA9IG5ldyBzMy5CdWNrZXQodGhpcywgJ0JlZHJvY2tMb2dCdWNrZXQnLCB7XG4gICAgICBidWNrZXROYW1lOiBgYmVkcm9jay1pbnZvY2F0aW9uLWxvZ3MtJHthY2NvdW50SWR9YCxcbiAgICAgIHJlbW92YWxQb2xpY3k6IGNkay5SZW1vdmFsUG9saWN5LlJFVEFJTixcbiAgICAgIGxpZmVjeWNsZVJ1bGVzOiBbXG4gICAgICAgIHtcbiAgICAgICAgICBleHBpcmF0aW9uOiBjZGsuRHVyYXRpb24uZGF5cyg5MCksXG4gICAgICAgICAgdHJhbnNpdGlvbnM6IFtcbiAgICAgICAgICAgIHtcbiAgICAgICAgICAgICAgc3RvcmFnZUNsYXNzOiBzMy5TdG9yYWdlQ2xhc3MuSU5URUxMSUdFTlRfVElFUklORyxcbiAgICAgICAgICAgICAgdHJhbnNpdGlvbkFmdGVyOiBjZGsuRHVyYXRpb24uZGF5cygzMCksXG4gICAgICAgICAgICB9LFxuICAgICAgICAgIF0sXG4gICAgICAgIH0sXG4gICAgICBdLFxuICAgIH0pO1xuXG4gICAgLy8gQXRoZW5hIOy/vOumrCDqsrDqs7wg7KCA7J6l7JqpIFMzIOuyhO2Ct1xuICAgIHRoaXMuYXRoZW5hUmVzdWx0c0J1Y2tldCA9IG5ldyBzMy5CdWNrZXQodGhpcywgJ0F0aGVuYVJlc3VsdHNCdWNrZXQnLCB7XG4gICAgICBidWNrZXROYW1lOiBgYmVkcm9jay1hdGhlbmEtcmVzdWx0cy0ke2FjY291bnRJZH1gLFxuICAgICAgcmVtb3ZhbFBvbGljeTogY2RrLlJlbW92YWxQb2xpY3kuREVTVFJPWSxcbiAgICAgIGF1dG9EZWxldGVPYmplY3RzOiB0cnVlLFxuICAgICAgbGlmZWN5Y2xlUnVsZXM6IFtcbiAgICAgICAge1xuICAgICAgICAgIGV4cGlyYXRpb246IGNkay5EdXJhdGlvbi5kYXlzKDcpLFxuICAgICAgICB9LFxuICAgICAgXSxcbiAgICB9KTtcblxuICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbiAgICAvLyAyLiBHbHVlIERhdGFiYXNlIChBdGhlbmEgRGF0YSBDYXRhbG9nKVxuICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cblxuICAgIHRoaXMuZ2x1ZURhdGFiYXNlID0gbmV3IGdsdWUuQ2ZuRGF0YWJhc2UodGhpcywgJ0JlZHJvY2tMb2dzRGF0YWJhc2UnLCB7XG4gICAgICBjYXRhbG9nSWQ6IGFjY291bnRJZCxcbiAgICAgIGRhdGFiYXNlSW5wdXQ6IHtcbiAgICAgICAgbmFtZTogJ2JlZHJvY2tfbG9nc19kYicsXG4gICAgICAgIGRlc2NyaXB0aW9uOiAnRGF0YWJhc2UgZm9yIEJlZHJvY2sgQVBJIGludm9jYXRpb24gbG9ncycsXG4gICAgICB9LFxuICAgIH0pO1xuXG4gICAgLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuICAgIC8vIDMuIEdsdWUgVGFibGVzIChBdGhlbmEgRXh0ZXJuYWwgVGFibGVzKVxuICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cblxuICAgIC8vIGJlZHJvY2tfaW52b2NhdGlvbnMg7YWM7J2067iUXG4gICAgY29uc3QgaW52b2NhdGlvbnNUYWJsZSA9IG5ldyBnbHVlLkNmblRhYmxlKHRoaXMsICdCZWRyb2NrSW52b2NhdGlvbnNUYWJsZScsIHtcbiAgICAgIGNhdGFsb2dJZDogYWNjb3VudElkLFxuICAgICAgZGF0YWJhc2VOYW1lOiAnYmVkcm9ja19sb2dzX2RiJyxcbiAgICAgIHRhYmxlSW5wdXQ6IHtcbiAgICAgICAgbmFtZTogJ2JlZHJvY2tfaW52b2NhdGlvbnMnLFxuICAgICAgICBkZXNjcmlwdGlvbjogJ0JlZHJvY2sgQVBJIGludm9jYXRpb24gbG9ncycsXG4gICAgICAgIHRhYmxlVHlwZTogJ0VYVEVSTkFMX1RBQkxFJyxcbiAgICAgICAgcGFyYW1ldGVyczoge1xuICAgICAgICAgICdoYXNfZW5jcnlwdGVkX2RhdGEnOiAnZmFsc2UnLFxuICAgICAgICAgICdzZXJpYWxpemF0aW9uLmVuY29kaW5nJzogJ3V0Zi04JyxcbiAgICAgICAgfSxcbiAgICAgICAgc3RvcmFnZURlc2NyaXB0b3I6IHtcbiAgICAgICAgICBsb2NhdGlvbjogYHMzOi8vJHt0aGlzLmxvZ0J1Y2tldC5idWNrZXROYW1lfS9BV1NMb2dzLyR7YWNjb3VudElkfS9CZWRyb2NrTW9kZWxJbnZvY2F0aW9uTG9ncy8ke3JlZ2lvbn0vYCxcbiAgICAgICAgICBpbnB1dEZvcm1hdDogJ29yZy5hcGFjaGUuaGFkb29wLm1hcHJlZC5UZXh0SW5wdXRGb3JtYXQnLFxuICAgICAgICAgIG91dHB1dEZvcm1hdDogJ29yZy5hcGFjaGUuaGFkb29wLmhpdmUucWwuaW8uSWdub3JlS2V5VGV4dE91dHB1dEZvcm1hdCcsXG4gICAgICAgICAgc2VyZGVJbmZvOiB7XG4gICAgICAgICAgICBzZXJpYWxpemF0aW9uTGlicmFyeTogJ29yZy5vcGVueC5kYXRhLmpzb25zZXJkZS5Kc29uU2VyRGUnLFxuICAgICAgICAgICAgcGFyYW1ldGVyczoge1xuICAgICAgICAgICAgICAnaWdub3JlLm1hbGZvcm1lZC5qc29uJzogJ3RydWUnLFxuICAgICAgICAgICAgfSxcbiAgICAgICAgICB9LFxuICAgICAgICAgIGNvbHVtbnM6IFtcbiAgICAgICAgICAgIHsgbmFtZTogJ3NjaGVtYVR5cGUnLCB0eXBlOiAnc3RyaW5nJyB9LFxuICAgICAgICAgICAgeyBuYW1lOiAnc2NoZW1hVmVyc2lvbicsIHR5cGU6ICdzdHJpbmcnIH0sXG4gICAgICAgICAgICB7IG5hbWU6ICd0aW1lc3RhbXAnLCB0eXBlOiAnc3RyaW5nJyB9LFxuICAgICAgICAgICAgeyBuYW1lOiAnYWNjb3VudElkJywgdHlwZTogJ3N0cmluZycgfSxcbiAgICAgICAgICAgIHsgbmFtZTogJ3JlZ2lvbicsIHR5cGU6ICdzdHJpbmcnIH0sXG4gICAgICAgICAgICB7IG5hbWU6ICdyZXF1ZXN0SWQnLCB0eXBlOiAnc3RyaW5nJyB9LFxuICAgICAgICAgICAgeyBuYW1lOiAnb3BlcmF0aW9uJywgdHlwZTogJ3N0cmluZycgfSxcbiAgICAgICAgICAgIHsgbmFtZTogJ21vZGVsSWQnLCB0eXBlOiAnc3RyaW5nJyB9LFxuICAgICAgICAgICAgeyBuYW1lOiAnaW5mZXJlbmNlUmVnaW9uJywgdHlwZTogJ3N0cmluZycgfSxcbiAgICAgICAgICAgIHsgbmFtZTogJ2Vycm9yQ29kZScsIHR5cGU6ICdzdHJpbmcnIH0sXG4gICAgICAgICAgICB7IG5hbWU6ICdpZGVudGl0eScsIHR5cGU6ICdzdHJ1Y3Q8YXJuOnN0cmluZz4nIH0sXG4gICAgICAgICAgICB7IG5hbWU6ICdpbnB1dCcsIHR5cGU6ICdzdHJ1Y3Q8aW5wdXRDb250ZW50VHlwZTpzdHJpbmcsaW5wdXRCb2R5SnNvbjpzdHJpbmcsaW5wdXRUb2tlbkNvdW50OmludD4nIH0sXG4gICAgICAgICAgICB7IG5hbWU6ICdvdXRwdXQnLCB0eXBlOiAnc3RydWN0PG91dHB1dENvbnRlbnRUeXBlOnN0cmluZyxvdXRwdXRCb2R5SnNvbjpzdHJpbmcsb3V0cHV0VG9rZW5Db3VudDppbnQ+JyB9LFxuICAgICAgICAgIF0sXG4gICAgICAgIH0sXG4gICAgICB9LFxuICAgIH0pO1xuICAgIGludm9jYXRpb25zVGFibGUuYWRkRGVwZW5kZW5jeSh0aGlzLmdsdWVEYXRhYmFzZSk7XG5cbiAgICAvLyBiZWRyb2NrX21lc3NhZ2VzIO2FjOydtOu4lCAo64yA7ZmUIOuCtOyaqeyaqSlcbiAgICBjb25zdCBtZXNzYWdlc1RhYmxlID0gbmV3IGdsdWUuQ2ZuVGFibGUodGhpcywgJ0JlZHJvY2tNZXNzYWdlc1RhYmxlJywge1xuICAgICAgY2F0YWxvZ0lkOiBhY2NvdW50SWQsXG4gICAgICBkYXRhYmFzZU5hbWU6ICdiZWRyb2NrX2xvZ3NfZGInLFxuICAgICAgdGFibGVJbnB1dDoge1xuICAgICAgICBuYW1lOiAnYmVkcm9ja19tZXNzYWdlcycsXG4gICAgICAgIGRlc2NyaXB0aW9uOiAnQmVkcm9jayBjb252ZXJzYXRpb24gbWVzc2FnZXMnLFxuICAgICAgICB0YWJsZVR5cGU6ICdFWFRFUk5BTF9UQUJMRScsXG4gICAgICAgIHBhcmFtZXRlcnM6IHtcbiAgICAgICAgICAnaGFzX2VuY3J5cHRlZF9kYXRhJzogJ2ZhbHNlJyxcbiAgICAgICAgfSxcbiAgICAgICAgc3RvcmFnZURlc2NyaXB0b3I6IHtcbiAgICAgICAgICBsb2NhdGlvbjogYHMzOi8vJHt0aGlzLmxvZ0J1Y2tldC5idWNrZXROYW1lfS9BV1NMb2dzLyR7YWNjb3VudElkfS9CZWRyb2NrTW9kZWxJbnZvY2F0aW9uTG9ncy8ke3JlZ2lvbn0vYCxcbiAgICAgICAgICBpbnB1dEZvcm1hdDogJ29yZy5hcGFjaGUuaGFkb29wLm1hcHJlZC5UZXh0SW5wdXRGb3JtYXQnLFxuICAgICAgICAgIG91dHB1dEZvcm1hdDogJ29yZy5hcGFjaGUuaGFkb29wLmhpdmUucWwuaW8uSWdub3JlS2V5VGV4dE91dHB1dEZvcm1hdCcsXG4gICAgICAgICAgc2VyZGVJbmZvOiB7XG4gICAgICAgICAgICBzZXJpYWxpemF0aW9uTGlicmFyeTogJ29yZy5vcGVueC5kYXRhLmpzb25zZXJkZS5Kc29uU2VyRGUnLFxuICAgICAgICAgICAgcGFyYW1ldGVyczoge1xuICAgICAgICAgICAgICAnaWdub3JlLm1hbGZvcm1lZC5qc29uJzogJ3RydWUnLFxuICAgICAgICAgICAgfSxcbiAgICAgICAgICB9LFxuICAgICAgICAgIGNvbHVtbnM6IFtcbiAgICAgICAgICAgIHsgbmFtZTogJ21lc3NhZ2VzJywgdHlwZTogJ2FycmF5PHN0cnVjdDxyb2xlOnN0cmluZyxjb250ZW50OnN0cmluZz4+JyB9LFxuICAgICAgICAgICAgeyBuYW1lOiAnc3lzdGVtJywgdHlwZTogJ2FycmF5PHN0cnVjdDx0eXBlOnN0cmluZyx0ZXh0OnN0cmluZz4+JyB9LFxuICAgICAgICAgICAgeyBuYW1lOiAnbWF4X3Rva2VucycsIHR5cGU6ICdpbnQnIH0sXG4gICAgICAgICAgICB7IG5hbWU6ICdhbnRocm9waWNfdmVyc2lvbicsIHR5cGU6ICdzdHJpbmcnIH0sXG4gICAgICAgICAgXSxcbiAgICAgICAgfSxcbiAgICAgIH0sXG4gICAgfSk7XG4gICAgbWVzc2FnZXNUYWJsZS5hZGREZXBlbmRlbmN5KHRoaXMuZ2x1ZURhdGFiYXNlKTtcblxuICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbiAgICAvLyA0LiBBdGhlbmEgV29ya2dyb3VwXG4gICAgLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuXG4gICAgY29uc3QgYXRoZW5hV29ya2dyb3VwID0gbmV3IGF0aGVuYS5DZm5Xb3JrR3JvdXAodGhpcywgJ0JlZHJvY2tBdGhlbmFXb3JrZ3JvdXAnLCB7XG4gICAgICBuYW1lOiAnYmVkcm9jay1hbmFseXRpY3Mtd29ya2dyb3VwJyxcbiAgICAgIGRlc2NyaXB0aW9uOiAnV29ya2dyb3VwIGZvciBCZWRyb2NrIGFuYWx5dGljcyBxdWVyaWVzJyxcbiAgICAgIHJlY3Vyc2l2ZURlbGV0ZU9wdGlvbjogdHJ1ZSxcbiAgICAgIHdvcmtHcm91cENvbmZpZ3VyYXRpb246IHtcbiAgICAgICAgcmVzdWx0Q29uZmlndXJhdGlvbjoge1xuICAgICAgICAgIG91dHB1dExvY2F0aW9uOiBgczM6Ly8ke3RoaXMuYXRoZW5hUmVzdWx0c0J1Y2tldC5idWNrZXROYW1lfS9yZXN1bHRzL2AsXG4gICAgICAgIH0sXG4gICAgICAgIGVuZm9yY2VXb3JrR3JvdXBDb25maWd1cmF0aW9uOiB0cnVlLFxuICAgICAgICBwdWJsaXNoQ2xvdWRXYXRjaE1ldHJpY3NFbmFibGVkOiB0cnVlLFxuICAgICAgICBieXRlc1NjYW5uZWRDdXRvZmZQZXJRdWVyeTogMTA3Mzc0MTgyNDAsIC8vIDEwR0JcbiAgICAgIH0sXG4gICAgfSk7XG5cbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4gICAgLy8gNS4gQXRoZW5hIE5hbWVkIFF1ZXJpZXMgKFZpZXdzIGFzIFNRTClcbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5cbiAgICAvLyBiZWRyb2NrX2FuYWx5dGljcyDrt7Ag7IOd7ISxIOy/vOumrFxuICAgIGNvbnN0IGFuYWx5dGljc1ZpZXdRdWVyeSA9IG5ldyBhdGhlbmEuQ2ZuTmFtZWRRdWVyeSh0aGlzLCAnQW5hbHl0aWNzVmlld1F1ZXJ5Jywge1xuICAgICAgZGF0YWJhc2U6ICdiZWRyb2NrX2xvZ3NfZGInLFxuICAgICAgd29ya0dyb3VwOiBhdGhlbmFXb3JrZ3JvdXAubmFtZSxcbiAgICAgIG5hbWU6ICdjcmVhdGVfYmVkcm9ja19hbmFseXRpY3NfdmlldycsXG4gICAgICBkZXNjcmlwdGlvbjogJ0NyZWF0ZXMgdGhlIGJlZHJvY2tfYW5hbHl0aWNzIHZpZXcgd2l0aCBjb3N0IGNhbGN1bGF0aW9ucycsXG4gICAgICBxdWVyeVN0cmluZzogYFxuQ1JFQVRFIE9SIFJFUExBQ0UgVklFVyBiZWRyb2NrX2xvZ3NfZGIuYmVkcm9ja19hbmFseXRpY3MgQVNcblNFTEVDVFxuICB0aW1lc3RhbXAsXG4gIGNhc3QoZnJvbV9pc284NjAxX3RpbWVzdGFtcCh0aW1lc3RhbXApIEFTIHRpbWVzdGFtcCkgQVMgZXZlbnRfdGltZSxcbiAgY2FzdChkYXRlKGZyb21faXNvODYwMV90aW1lc3RhbXAodGltZXN0YW1wKSkgQVMgZGF0ZSkgQVMgZXZlbnRfZGF0ZSxcbiAgaG91cihmcm9tX2lzbzg2MDFfdGltZXN0YW1wKHRpbWVzdGFtcCkpIEFTIGV2ZW50X2hvdXIsXG4gIGRheV9vZl93ZWVrKGZyb21faXNvODYwMV90aW1lc3RhbXAodGltZXN0YW1wKSkgQVMgZGF5X29mX3dlZWssXG4gIGFjY291bnRJZCxcbiAgcmVnaW9uLFxuICByZXF1ZXN0SWQsXG4gIG9wZXJhdGlvbixcbiAgbW9kZWxJZCxcbiAgaW5mZXJlbmNlUmVnaW9uLFxuICBlcnJvckNvZGUsXG4gIGlkZW50aXR5LmFybiBBUyB1c2VyX2FybixcbiAgQ09BTEVTQ0UoaW5wdXQuaW5wdXRUb2tlbkNvdW50LCAwKSBBUyBpbnB1dF90b2tlbnMsXG4gIENPQUxFU0NFKG91dHB1dC5vdXRwdXRUb2tlbkNvdW50LCAwKSBBUyBvdXRwdXRfdG9rZW5zLFxuICBDT0FMRVNDRShpbnB1dC5pbnB1dFRva2VuQ291bnQsIDApICsgQ09BTEVTQ0Uob3V0cHV0Lm91dHB1dFRva2VuQ291bnQsIDApIEFTIHRvdGFsX3Rva2VucyxcbiAgQ0FTRVxuICAgIFdIRU4gbW9kZWxJZCBMSUtFICclY2xhdWRlLW9wdXMtNCUnIFRIRU5cbiAgICAgIChDT0FMRVNDRShpbnB1dC5pbnB1dFRva2VuQ291bnQsIDApICogMTUuMCAvIDEwMDAwMDApICtcbiAgICAgIChDT0FMRVNDRShvdXRwdXQub3V0cHV0VG9rZW5Db3VudCwgMCkgKiA3NS4wIC8gMTAwMDAwMClcbiAgICBXSEVOIG1vZGVsSWQgTElLRSAnJWNsYXVkZS1zb25uZXQlJyBUSEVOXG4gICAgICAoQ09BTEVTQ0UoaW5wdXQuaW5wdXRUb2tlbkNvdW50LCAwKSAqIDMuMCAvIDEwMDAwMDApICtcbiAgICAgIChDT0FMRVNDRShvdXRwdXQub3V0cHV0VG9rZW5Db3VudCwgMCkgKiAxNS4wIC8gMTAwMDAwMClcbiAgICBXSEVOIG1vZGVsSWQgTElLRSAnJWNsYXVkZS1oYWlrdSUnIFRIRU5cbiAgICAgIChDT0FMRVNDRShpbnB1dC5pbnB1dFRva2VuQ291bnQsIDApICogMC4yNSAvIDEwMDAwMDApICtcbiAgICAgIChDT0FMRVNDRShvdXRwdXQub3V0cHV0VG9rZW5Db3VudCwgMCkgKiAxLjI1IC8gMTAwMDAwMClcbiAgICBXSEVOIG1vZGVsSWQgTElLRSAnJXRpdGFuJScgVEhFTlxuICAgICAgKENPQUxFU0NFKGlucHV0LmlucHV0VG9rZW5Db3VudCwgMCkgKiAwLjMgLyAxMDAwMDAwKSArXG4gICAgICAoQ09BTEVTQ0Uob3V0cHV0Lm91dHB1dFRva2VuQ291bnQsIDApICogMC40IC8gMTAwMDAwMClcbiAgICBFTFNFXG4gICAgICAoQ09BTEVTQ0UoaW5wdXQuaW5wdXRUb2tlbkNvdW50LCAwKSAqIDEuMCAvIDEwMDAwMDApICtcbiAgICAgIChDT0FMRVNDRShvdXRwdXQub3V0cHV0VG9rZW5Db3VudCwgMCkgKiAyLjAgLyAxMDAwMDAwKVxuICBFTkQgQVMgZXN0aW1hdGVkX2Nvc3RfdXNkLFxuICBDQVNFXG4gICAgV0hFTiBtb2RlbElkIExJS0UgJyVvcHVzJScgVEhFTiAnT3B1cydcbiAgICBXSEVOIG1vZGVsSWQgTElLRSAnJXNvbm5ldCUnIFRIRU4gJ1Nvbm5ldCdcbiAgICBXSEVOIG1vZGVsSWQgTElLRSAnJWhhaWt1JScgVEhFTiAnSGFpa3UnXG4gICAgV0hFTiBtb2RlbElkIExJS0UgJyV0aXRhbiUnIFRIRU4gJ1RpdGFuJ1xuICAgIFdIRU4gbW9kZWxJZCBMSUtFICclbGxhbWElJyBUSEVOICdMbGFtYSdcbiAgICBXSEVOIG1vZGVsSWQgTElLRSAnJW1pc3RyYWwlJyBUSEVOICdNaXN0cmFsJ1xuICAgIEVMU0UgJ090aGVyJ1xuICBFTkQgQVMgbW9kZWxfZmFtaWx5LFxuICBDQVNFXG4gICAgV0hFTiBlcnJvckNvZGUgSVMgTlVMTCBPUiBlcnJvckNvZGUgPSAnJyBUSEVOICdTdWNjZXNzJ1xuICAgIEVMU0UgJ0Vycm9yJ1xuICBFTkQgQVMgc3RhdHVzXG5GUk9NIGJlZHJvY2tfbG9nc19kYi5iZWRyb2NrX2ludm9jYXRpb25zXG5XSEVSRSB0aW1lc3RhbXAgSVMgTk9UIE5VTExcbiAgQU5EIHRpbWVzdGFtcCBMSUtFICcyMCUnXG4gIEFORCBzY2hlbWFUeXBlID0gJ01vZGVsSW52b2NhdGlvbkxvZydcbiAgICAgIGAsXG4gICAgfSk7XG4gICAgYW5hbHl0aWNzVmlld1F1ZXJ5LmFkZERlcGVuZGVuY3koaW52b2NhdGlvbnNUYWJsZSk7XG5cbiAgICAvLyBjb252ZXJzYXRpb25fdmlldyDrt7Ag7IOd7ISxIOy/vOumrFxuICAgIGNvbnN0IGNvbnZlcnNhdGlvblZpZXdRdWVyeSA9IG5ldyBhdGhlbmEuQ2ZuTmFtZWRRdWVyeSh0aGlzLCAnQ29udmVyc2F0aW9uVmlld1F1ZXJ5Jywge1xuICAgICAgZGF0YWJhc2U6ICdiZWRyb2NrX2xvZ3NfZGInLFxuICAgICAgd29ya0dyb3VwOiBhdGhlbmFXb3JrZ3JvdXAubmFtZSxcbiAgICAgIG5hbWU6ICdjcmVhdGVfY29udmVyc2F0aW9uX3ZpZXcnLFxuICAgICAgZGVzY3JpcHRpb246ICdDcmVhdGVzIHRoZSBjb252ZXJzYXRpb25fdmlldyBmb3IgY2hhdCBoaXN0b3J5JyxcbiAgICAgIHF1ZXJ5U3RyaW5nOiBgXG5DUkVBVEUgT1IgUkVQTEFDRSBWSUVXIGJlZHJvY2tfbG9nc19kYi5jb252ZXJzYXRpb25fdmlldyBBU1xuV0lUSCBwYXJzZWRfbWVzc2FnZXMgQVMgKFxuICBTRUxFQ1RcbiAgICBcIiRwYXRoXCIgYXMgZmlsZV9wYXRoLFxuICAgIHJlZ2V4cF9leHRyYWN0KFwiJHBhdGhcIiwgJy4qLyhcXFxcZHs0fSkvKFxcXFxkezJ9KS8oXFxcXGR7Mn0pLyhcXFxcZHsyfSkvLionLCAxKSBhcyBsb2dfeWVhcixcbiAgICByZWdleHBfZXh0cmFjdChcIiRwYXRoXCIsICcuKi8oXFxcXGR7NH0pLyhcXFxcZHsyfSkvKFxcXFxkezJ9KS8oXFxcXGR7Mn0pLy4qJywgMikgYXMgbG9nX21vbnRoLFxuICAgIHJlZ2V4cF9leHRyYWN0KFwiJHBhdGhcIiwgJy4qLyhcXFxcZHs0fSkvKFxcXFxkezJ9KS8oXFxcXGR7Mn0pLyhcXFxcZHsyfSkvLionLCAzKSBhcyBsb2dfZGF5LFxuICAgIHJlZ2V4cF9leHRyYWN0KFwiJHBhdGhcIiwgJy4qLyhcXFxcZHs0fSkvKFxcXFxkezJ9KS8oXFxcXGR7Mn0pLyhcXFxcZHsyfSkvLionLCA0KSBhcyBsb2dfaG91cixcbiAgICBpZHggYXMgbWVzc2FnZV9vcmRlcixcbiAgICBtc2cucm9sZSxcbiAgICBDQVNFXG4gICAgICBXSEVOIGpzb25fYXJyYXlfbGVuZ3RoKGpzb25fcGFyc2UobXNnLmNvbnRlbnQpKSA+PSA0IFRIRU4ganNvbl9leHRyYWN0X3NjYWxhcihqc29uX3BhcnNlKG1zZy5jb250ZW50KSwgJyRbM10udGV4dCcpXG4gICAgICBXSEVOIGpzb25fYXJyYXlfbGVuZ3RoKGpzb25fcGFyc2UobXNnLmNvbnRlbnQpKSA+PSAzIFRIRU4ganNvbl9leHRyYWN0X3NjYWxhcihqc29uX3BhcnNlKG1zZy5jb250ZW50KSwgJyRbMl0udGV4dCcpXG4gICAgICBXSEVOIGpzb25fYXJyYXlfbGVuZ3RoKGpzb25fcGFyc2UobXNnLmNvbnRlbnQpKSA+PSAyIFRIRU4ganNvbl9leHRyYWN0X3NjYWxhcihqc29uX3BhcnNlKG1zZy5jb250ZW50KSwgJyRbMV0udGV4dCcpXG4gICAgICBFTFNFIGpzb25fZXh0cmFjdF9zY2FsYXIoanNvbl9wYXJzZShtc2cuY29udGVudCksICckWzBdLnRleHQnKVxuICAgIEVORCBhcyBtZXNzYWdlX3RleHRcbiAgRlJPTSBiZWRyb2NrX2xvZ3NfZGIuYmVkcm9ja19tZXNzYWdlc1xuICBDUk9TUyBKT0lOIFVOTkVTVChtZXNzYWdlcykgV0lUSCBPUkRJTkFMSVRZIEFTIHQobXNnLCBpZHgpXG4gIFdIRVJFIG1zZy5yb2xlIElOICgndXNlcicsICdhc3Npc3RhbnQnKVxuICAgIEFORCBtc2cuY29udGVudCBOT1QgTElLRSAnJXRvb2xfcmVzdWx0JSdcbiAgICBBTkQgbXNnLmNvbnRlbnQgTk9UIExJS0UgJyV0b29sX3VzZSUnXG4pLFxuZGVkdXBlZCBBUyAoXG4gIFNFTEVDVFxuICAgIHJvbGUsXG4gICAgbWVzc2FnZV90ZXh0LFxuICAgIE1JTihmaWxlX3BhdGgpIGFzIGZpbGVfcGF0aCxcbiAgICBNSU4obWVzc2FnZV9vcmRlcikgYXMgbWVzc2FnZV9vcmRlclxuICBGUk9NIHBhcnNlZF9tZXNzYWdlc1xuICBXSEVSRSBtZXNzYWdlX3RleHQgSVMgTk9UIE5VTExcbiAgICBBTkQgbWVzc2FnZV90ZXh0ICE9ICcnXG4gICAgQU5EIG1lc3NhZ2VfdGV4dCBOT1QgTElLRSAnJTxzeXN0ZW0tcmVtaW5kZXI+JSdcbiAgICBBTkQgbWVzc2FnZV90ZXh0IE5PVCBMSUtFICclU1VHR0VTVElPTiBNT0RFJSdcbiAgICBBTkQgbGVuZ3RoKG1lc3NhZ2VfdGV4dCkgPiA1XG4gIEdST1VQIEJZIHJvbGUsIG1lc3NhZ2VfdGV4dFxuKVxuU0VMRUNUIGZpbGVfcGF0aCwgbWVzc2FnZV9vcmRlciwgcm9sZSwgbWVzc2FnZV90ZXh0XG5GUk9NIGRlZHVwZWRcbiAgICAgIGAsXG4gICAgfSk7XG4gICAgY29udmVyc2F0aW9uVmlld1F1ZXJ5LmFkZERlcGVuZGVuY3kobWVzc2FnZXNUYWJsZSk7XG5cbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4gICAgLy8gNi4gQ3VzdG9tIFJlc291cmNlOiBCZWRyb2NrIE1vZGVsIEludm9jYXRpb24gTG9nZ2luZyDshKTsoJVcbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5cbiAgICBjb25zdCBiZWRyb2NrTG9nZ2luZ1JvbGUgPSBuZXcgaWFtLlJvbGUodGhpcywgJ0JlZHJvY2tMb2dnaW5nQ29uZmlnUm9sZScsIHtcbiAgICAgIGFzc3VtZWRCeTogbmV3IGlhbS5TZXJ2aWNlUHJpbmNpcGFsKCdsYW1iZGEuYW1hem9uYXdzLmNvbScpLFxuICAgICAgbWFuYWdlZFBvbGljaWVzOiBbXG4gICAgICAgIGlhbS5NYW5hZ2VkUG9saWN5LmZyb21Bd3NNYW5hZ2VkUG9saWN5TmFtZSgnc2VydmljZS1yb2xlL0FXU0xhbWJkYUJhc2ljRXhlY3V0aW9uUm9sZScpLFxuICAgICAgXSxcbiAgICAgIGlubGluZVBvbGljaWVzOiB7XG4gICAgICAgIEJlZHJvY2tMb2dnaW5nUG9saWN5OiBuZXcgaWFtLlBvbGljeURvY3VtZW50KHtcbiAgICAgICAgICBzdGF0ZW1lbnRzOiBbXG4gICAgICAgICAgICBuZXcgaWFtLlBvbGljeVN0YXRlbWVudCh7XG4gICAgICAgICAgICAgIGFjdGlvbnM6IFtcbiAgICAgICAgICAgICAgICAnYmVkcm9jazpQdXRNb2RlbEludm9jYXRpb25Mb2dnaW5nQ29uZmlndXJhdGlvbicsXG4gICAgICAgICAgICAgICAgJ2JlZHJvY2s6R2V0TW9kZWxJbnZvY2F0aW9uTG9nZ2luZ0NvbmZpZ3VyYXRpb24nLFxuICAgICAgICAgICAgICBdLFxuICAgICAgICAgICAgICByZXNvdXJjZXM6IFsnKiddLFxuICAgICAgICAgICAgfSksXG4gICAgICAgICAgICBuZXcgaWFtLlBvbGljeVN0YXRlbWVudCh7XG4gICAgICAgICAgICAgIGFjdGlvbnM6IFsnczM6UHV0T2JqZWN0JywgJ3MzOkdldEJ1Y2tldExvY2F0aW9uJ10sXG4gICAgICAgICAgICAgIHJlc291cmNlczogW1xuICAgICAgICAgICAgICAgIHRoaXMubG9nQnVja2V0LmJ1Y2tldEFybixcbiAgICAgICAgICAgICAgICBgJHt0aGlzLmxvZ0J1Y2tldC5idWNrZXRBcm59LypgLFxuICAgICAgICAgICAgICBdLFxuICAgICAgICAgICAgfSksXG4gICAgICAgICAgXSxcbiAgICAgICAgfSksXG4gICAgICB9LFxuICAgIH0pO1xuXG4gICAgY29uc3QgYmVkcm9ja0xvZ2dpbmdDb25maWcgPSBuZXcgY3IuQXdzQ3VzdG9tUmVzb3VyY2UodGhpcywgJ0JlZHJvY2tMb2dnaW5nQ29uZmlnJywge1xuICAgICAgb25DcmVhdGU6IHtcbiAgICAgICAgc2VydmljZTogJ0JlZHJvY2snLFxuICAgICAgICBhY3Rpb246ICdwdXRNb2RlbEludm9jYXRpb25Mb2dnaW5nQ29uZmlndXJhdGlvbicsXG4gICAgICAgIHBhcmFtZXRlcnM6IHtcbiAgICAgICAgICBsb2dnaW5nQ29uZmlnOiB7XG4gICAgICAgICAgICBzM0NvbmZpZzoge1xuICAgICAgICAgICAgICBidWNrZXROYW1lOiB0aGlzLmxvZ0J1Y2tldC5idWNrZXROYW1lLFxuICAgICAgICAgICAgICBrZXlQcmVmaXg6IGBBV1NMb2dzLyR7YWNjb3VudElkfS9CZWRyb2NrTW9kZWxJbnZvY2F0aW9uTG9nc2AsXG4gICAgICAgICAgICB9LFxuICAgICAgICAgICAgdGV4dERhdGFEZWxpdmVyeUVuYWJsZWQ6IHRydWUsXG4gICAgICAgICAgICBpbWFnZURhdGFEZWxpdmVyeUVuYWJsZWQ6IGZhbHNlLFxuICAgICAgICAgICAgZW1iZWRkaW5nRGF0YURlbGl2ZXJ5RW5hYmxlZDogZmFsc2UsXG4gICAgICAgICAgfSxcbiAgICAgICAgfSxcbiAgICAgICAgcGh5c2ljYWxSZXNvdXJjZUlkOiBjci5QaHlzaWNhbFJlc291cmNlSWQub2YoJ2JlZHJvY2stbG9nZ2luZy1jb25maWcnKSxcbiAgICAgIH0sXG4gICAgICBvblVwZGF0ZToge1xuICAgICAgICBzZXJ2aWNlOiAnQmVkcm9jaycsXG4gICAgICAgIGFjdGlvbjogJ3B1dE1vZGVsSW52b2NhdGlvbkxvZ2dpbmdDb25maWd1cmF0aW9uJyxcbiAgICAgICAgcGFyYW1ldGVyczoge1xuICAgICAgICAgIGxvZ2dpbmdDb25maWc6IHtcbiAgICAgICAgICAgIHMzQ29uZmlnOiB7XG4gICAgICAgICAgICAgIGJ1Y2tldE5hbWU6IHRoaXMubG9nQnVja2V0LmJ1Y2tldE5hbWUsXG4gICAgICAgICAgICAgIGtleVByZWZpeDogYEFXU0xvZ3MvJHthY2NvdW50SWR9L0JlZHJvY2tNb2RlbEludm9jYXRpb25Mb2dzYCxcbiAgICAgICAgICAgIH0sXG4gICAgICAgICAgICB0ZXh0RGF0YURlbGl2ZXJ5RW5hYmxlZDogdHJ1ZSxcbiAgICAgICAgICAgIGltYWdlRGF0YURlbGl2ZXJ5RW5hYmxlZDogZmFsc2UsXG4gICAgICAgICAgICBlbWJlZGRpbmdEYXRhRGVsaXZlcnlFbmFibGVkOiBmYWxzZSxcbiAgICAgICAgICB9LFxuICAgICAgICB9LFxuICAgICAgICBwaHlzaWNhbFJlc291cmNlSWQ6IGNyLlBoeXNpY2FsUmVzb3VyY2VJZC5vZignYmVkcm9jay1sb2dnaW5nLWNvbmZpZycpLFxuICAgICAgfSxcbiAgICAgIHJvbGU6IGJlZHJvY2tMb2dnaW5nUm9sZSxcbiAgICAgIHBvbGljeTogY3IuQXdzQ3VzdG9tUmVzb3VyY2VQb2xpY3kuZnJvbVNka0NhbGxzKHtcbiAgICAgICAgcmVzb3VyY2VzOiBjci5Bd3NDdXN0b21SZXNvdXJjZVBvbGljeS5BTllfUkVTT1VSQ0UsXG4gICAgICB9KSxcbiAgICB9KTtcblxuICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbiAgICAvLyA3LiBRdWlja1NpZ2h0IERhdGEgU291cmNlXG4gICAgLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuXG4gICAgY29uc3QgcXVpY2tTaWdodERhdGFTb3VyY2UgPSBuZXcgcXVpY2tzaWdodC5DZm5EYXRhU291cmNlKHRoaXMsICdCZWRyb2NrQXRoZW5hRGF0YVNvdXJjZScsIHtcbiAgICAgIGF3c0FjY291bnRJZDogYWNjb3VudElkLFxuICAgICAgZGF0YVNvdXJjZUlkOiAnYmVkcm9jay1hdGhlbmEtZGF0YXNvdXJjZScsXG4gICAgICBuYW1lOiAnQmVkcm9jayBBdGhlbmEgRGF0YSBTb3VyY2UnLFxuICAgICAgdHlwZTogJ0FUSEVOQScsXG4gICAgICBkYXRhU291cmNlUGFyYW1ldGVyczoge1xuICAgICAgICBhdGhlbmFQYXJhbWV0ZXJzOiB7XG4gICAgICAgICAgd29ya0dyb3VwOiBhdGhlbmFXb3JrZ3JvdXAubmFtZSxcbiAgICAgICAgfSxcbiAgICAgIH0sXG4gICAgICBwZXJtaXNzaW9uczogW1xuICAgICAgICB7XG4gICAgICAgICAgcHJpbmNpcGFsOiBwcm9wcy5xdWlja1NpZ2h0VXNlckFybixcbiAgICAgICAgICBhY3Rpb25zOiBbXG4gICAgICAgICAgICAncXVpY2tzaWdodDpEZXNjcmliZURhdGFTb3VyY2UnLFxuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6RGVzY3JpYmVEYXRhU291cmNlUGVybWlzc2lvbnMnLFxuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6UGFzc0RhdGFTb3VyY2UnLFxuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6VXBkYXRlRGF0YVNvdXJjZScsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpEZWxldGVEYXRhU291cmNlJyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OlVwZGF0ZURhdGFTb3VyY2VQZXJtaXNzaW9ucycsXG4gICAgICAgICAgXSxcbiAgICAgICAgfSxcbiAgICAgIF0sXG4gICAgfSk7XG4gICAgcXVpY2tTaWdodERhdGFTb3VyY2UuYWRkRGVwZW5kZW5jeShhdGhlbmFXb3JrZ3JvdXApO1xuXG4gICAgLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuICAgIC8vIDguIFF1aWNrU2lnaHQgRGF0YXNldHNcbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5cbiAgICAvLyBBbmFseXRpY3MgRGF0YXNldFxuICAgIGNvbnN0IGFuYWx5dGljc0RhdGFzZXQgPSBuZXcgcXVpY2tzaWdodC5DZm5EYXRhU2V0KHRoaXMsICdCZWRyb2NrQW5hbHl0aWNzRGF0YXNldCcsIHtcbiAgICAgIGF3c0FjY291bnRJZDogYWNjb3VudElkLFxuICAgICAgZGF0YVNldElkOiAnYmVkcm9jay1hbmFseXRpY3MtZGF0YXNldCcsXG4gICAgICBuYW1lOiAnQmVkcm9jayBBbmFseXRpY3MnLFxuICAgICAgaW1wb3J0TW9kZTogJ1NQSUNFJyxcbiAgICAgIHBoeXNpY2FsVGFibGVNYXA6IHtcbiAgICAgICAgJ2FuYWx5dGljcy10YWJsZSc6IHtcbiAgICAgICAgICBjdXN0b21TcWw6IHtcbiAgICAgICAgICAgIGRhdGFTb3VyY2VBcm46IHF1aWNrU2lnaHREYXRhU291cmNlLmF0dHJBcm4sXG4gICAgICAgICAgICBuYW1lOiAnYmVkcm9ja19hbmFseXRpY3MnLFxuICAgICAgICAgICAgc3FsUXVlcnk6ICdTRUxFQ1QgKiBGUk9NIGJlZHJvY2tfbG9nc19kYi5iZWRyb2NrX2FuYWx5dGljcycsXG4gICAgICAgICAgICBjb2x1bW5zOiBbXG4gICAgICAgICAgICAgIHsgbmFtZTogJ3RpbWVzdGFtcCcsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2V2ZW50X3RpbWUnLCB0eXBlOiAnREFURVRJTUUnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2V2ZW50X2RhdGUnLCB0eXBlOiAnREFURVRJTUUnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2V2ZW50X2hvdXInLCB0eXBlOiAnSU5URUdFUicgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAnZGF5X29mX3dlZWsnLCB0eXBlOiAnSU5URUdFUicgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAnYWNjb3VudElkJywgdHlwZTogJ1NUUklORycgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAncmVnaW9uJywgdHlwZTogJ1NUUklORycgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAncmVxdWVzdElkJywgdHlwZTogJ1NUUklORycgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAnb3BlcmF0aW9uJywgdHlwZTogJ1NUUklORycgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAnbW9kZWxJZCcsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2luZmVyZW5jZVJlZ2lvbicsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2Vycm9yQ29kZScsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ3VzZXJfYXJuJywgdHlwZTogJ1NUUklORycgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAnaW5wdXRfdG9rZW5zJywgdHlwZTogJ0lOVEVHRVInIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ291dHB1dF90b2tlbnMnLCB0eXBlOiAnSU5URUdFUicgfSxcbiAgICAgICAgICAgICAgeyBuYW1lOiAndG90YWxfdG9rZW5zJywgdHlwZTogJ0lOVEVHRVInIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2VzdGltYXRlZF9jb3N0X3VzZCcsIHR5cGU6ICdERUNJTUFMJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICdtb2RlbF9mYW1pbHknLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICdzdGF0dXMnLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgXSxcbiAgICAgICAgICB9LFxuICAgICAgICB9LFxuICAgICAgfSxcbiAgICAgIHBlcm1pc3Npb25zOiBbXG4gICAgICAgIHtcbiAgICAgICAgICBwcmluY2lwYWw6IHByb3BzLnF1aWNrU2lnaHRVc2VyQXJuLFxuICAgICAgICAgIGFjdGlvbnM6IFtcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkRlc2NyaWJlRGF0YVNldCcsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpEZXNjcmliZURhdGFTZXRQZXJtaXNzaW9ucycsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpQYXNzRGF0YVNldCcsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpEZXNjcmliZUluZ2VzdGlvbicsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpMaXN0SW5nZXN0aW9ucycsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpVcGRhdGVEYXRhU2V0JyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkRlbGV0ZURhdGFTZXQnLFxuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6Q3JlYXRlSW5nZXN0aW9uJyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkNhbmNlbEluZ2VzdGlvbicsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpVcGRhdGVEYXRhU2V0UGVybWlzc2lvbnMnLFxuICAgICAgICAgIF0sXG4gICAgICAgIH0sXG4gICAgICBdLFxuICAgIH0pO1xuICAgIGFuYWx5dGljc0RhdGFzZXQuYWRkRGVwZW5kZW5jeShxdWlja1NpZ2h0RGF0YVNvdXJjZSk7XG5cbiAgICAvLyBJbnZvY2F0aW9ucyBEYXRhc2V0XG4gICAgY29uc3QgaW52b2NhdGlvbnNEYXRhc2V0ID0gbmV3IHF1aWNrc2lnaHQuQ2ZuRGF0YVNldCh0aGlzLCAnQmVkcm9ja0ludm9jYXRpb25zRGF0YXNldCcsIHtcbiAgICAgIGF3c0FjY291bnRJZDogYWNjb3VudElkLFxuICAgICAgZGF0YVNldElkOiAnYmVkcm9jay1pbnZvY2F0aW9ucy1kYXRhc2V0JyxcbiAgICAgIG5hbWU6ICdCZWRyb2NrIEludm9jYXRpb25zJyxcbiAgICAgIGltcG9ydE1vZGU6ICdTUElDRScsXG4gICAgICBwaHlzaWNhbFRhYmxlTWFwOiB7XG4gICAgICAgICdpbnZvY2F0aW9ucy10YWJsZSc6IHtcbiAgICAgICAgICBjdXN0b21TcWw6IHtcbiAgICAgICAgICAgIGRhdGFTb3VyY2VBcm46IHF1aWNrU2lnaHREYXRhU291cmNlLmF0dHJBcm4sXG4gICAgICAgICAgICBuYW1lOiAnYmVkcm9ja19pbnZvY2F0aW9ucycsXG4gICAgICAgICAgICBzcWxRdWVyeTogYFNFTEVDVCB0aW1lc3RhbXAsIGFjY291bnRJZCwgcmVnaW9uLCByZXF1ZXN0SWQsIG9wZXJhdGlvbiwgbW9kZWxJZCwgaW5mZXJlbmNlUmVnaW9uLCBlcnJvckNvZGUsIGlkZW50aXR5LmFybiBhcyB1c2VyX2FybiwgaW5wdXQuaW5wdXRUb2tlbkNvdW50IGFzIGlucHV0X3Rva2Vucywgb3V0cHV0Lm91dHB1dFRva2VuQ291bnQgYXMgb3V0cHV0X3Rva2VucyBGUk9NIGJlZHJvY2tfbG9nc19kYi5iZWRyb2NrX2ludm9jYXRpb25zIFdIRVJFIHNjaGVtYVR5cGUgPSAnTW9kZWxJbnZvY2F0aW9uTG9nJ2AsXG4gICAgICAgICAgICBjb2x1bW5zOiBbXG4gICAgICAgICAgICAgIHsgbmFtZTogJ3RpbWVzdGFtcCcsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2FjY291bnRJZCcsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ3JlZ2lvbicsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ3JlcXVlc3RJZCcsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ29wZXJhdGlvbicsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ21vZGVsSWQnLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICdpbmZlcmVuY2VSZWdpb24nLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICdlcnJvckNvZGUnLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICd1c2VyX2FybicsIHR5cGU6ICdTVFJJTkcnIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ2lucHV0X3Rva2VucycsIHR5cGU6ICdJTlRFR0VSJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICdvdXRwdXRfdG9rZW5zJywgdHlwZTogJ0lOVEVHRVInIH0sXG4gICAgICAgICAgICBdLFxuICAgICAgICAgIH0sXG4gICAgICAgIH0sXG4gICAgICB9LFxuICAgICAgcGVybWlzc2lvbnM6IFtcbiAgICAgICAge1xuICAgICAgICAgIHByaW5jaXBhbDogcHJvcHMucXVpY2tTaWdodFVzZXJBcm4sXG4gICAgICAgICAgYWN0aW9uczogW1xuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6RGVzY3JpYmVEYXRhU2V0JyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkRlc2NyaWJlRGF0YVNldFBlcm1pc3Npb25zJyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OlBhc3NEYXRhU2V0JyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkRlc2NyaWJlSW5nZXN0aW9uJyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0Okxpc3RJbmdlc3Rpb25zJyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OlVwZGF0ZURhdGFTZXQnLFxuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6RGVsZXRlRGF0YVNldCcsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpDcmVhdGVJbmdlc3Rpb24nLFxuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6Q2FuY2VsSW5nZXN0aW9uJyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OlVwZGF0ZURhdGFTZXRQZXJtaXNzaW9ucycsXG4gICAgICAgICAgXSxcbiAgICAgICAgfSxcbiAgICAgIF0sXG4gICAgfSk7XG4gICAgaW52b2NhdGlvbnNEYXRhc2V0LmFkZERlcGVuZGVuY3kocXVpY2tTaWdodERhdGFTb3VyY2UpO1xuXG4gICAgLy8gQ29udmVyc2F0aW9ucyBEYXRhc2V0XG4gICAgY29uc3QgY29udmVyc2F0aW9uc0RhdGFzZXQgPSBuZXcgcXVpY2tzaWdodC5DZm5EYXRhU2V0KHRoaXMsICdCZWRyb2NrQ29udmVyc2F0aW9uc0RhdGFzZXQnLCB7XG4gICAgICBhd3NBY2NvdW50SWQ6IGFjY291bnRJZCxcbiAgICAgIGRhdGFTZXRJZDogJ2JlZHJvY2stY29udmVyc2F0aW9ucy1kYXRhc2V0JyxcbiAgICAgIG5hbWU6ICdCZWRyb2NrIENvbnZlcnNhdGlvbnMnLFxuICAgICAgaW1wb3J0TW9kZTogJ1NQSUNFJyxcbiAgICAgIHBoeXNpY2FsVGFibGVNYXA6IHtcbiAgICAgICAgJ2NvbnZlcnNhdGlvbnMtdGFibGUnOiB7XG4gICAgICAgICAgY3VzdG9tU3FsOiB7XG4gICAgICAgICAgICBkYXRhU291cmNlQXJuOiBxdWlja1NpZ2h0RGF0YVNvdXJjZS5hdHRyQXJuLFxuICAgICAgICAgICAgbmFtZTogJ2NvbnZlcnNhdGlvbl92aWV3JyxcbiAgICAgICAgICAgIHNxbFF1ZXJ5OiAnU0VMRUNUICogRlJPTSBiZWRyb2NrX2xvZ3NfZGIuY29udmVyc2F0aW9uX3ZpZXcnLFxuICAgICAgICAgICAgY29sdW1uczogW1xuICAgICAgICAgICAgICB7IG5hbWU6ICdmaWxlX3BhdGgnLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICdtZXNzYWdlX29yZGVyJywgdHlwZTogJ0lOVEVHRVInIH0sXG4gICAgICAgICAgICAgIHsgbmFtZTogJ3JvbGUnLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgICB7IG5hbWU6ICdtZXNzYWdlX3RleHQnLCB0eXBlOiAnU1RSSU5HJyB9LFxuICAgICAgICAgICAgXSxcbiAgICAgICAgICB9LFxuICAgICAgICB9LFxuICAgICAgfSxcbiAgICAgIHBlcm1pc3Npb25zOiBbXG4gICAgICAgIHtcbiAgICAgICAgICBwcmluY2lwYWw6IHByb3BzLnF1aWNrU2lnaHRVc2VyQXJuLFxuICAgICAgICAgIGFjdGlvbnM6IFtcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkRlc2NyaWJlRGF0YVNldCcsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpEZXNjcmliZURhdGFTZXRQZXJtaXNzaW9ucycsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpQYXNzRGF0YVNldCcsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpEZXNjcmliZUluZ2VzdGlvbicsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpMaXN0SW5nZXN0aW9ucycsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpVcGRhdGVEYXRhU2V0JyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkRlbGV0ZURhdGFTZXQnLFxuICAgICAgICAgICAgJ3F1aWNrc2lnaHQ6Q3JlYXRlSW5nZXN0aW9uJyxcbiAgICAgICAgICAgICdxdWlja3NpZ2h0OkNhbmNlbEluZ2VzdGlvbicsXG4gICAgICAgICAgICAncXVpY2tzaWdodDpVcGRhdGVEYXRhU2V0UGVybWlzc2lvbnMnLFxuICAgICAgICAgIF0sXG4gICAgICAgIH0sXG4gICAgICBdLFxuICAgIH0pO1xuICAgIGNvbnZlcnNhdGlvbnNEYXRhc2V0LmFkZERlcGVuZGVuY3kocXVpY2tTaWdodERhdGFTb3VyY2UpO1xuXG4gICAgLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuICAgIC8vIDkuIFF1aWNrU2lnaHQgU1BJQ0UgUmVmcmVzaCBTY2hlZHVsZXNcbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5cbiAgICBjb25zdCBzY2hlZHVsZVRpbWV6b25lID0gJ0FzaWEvU2VvdWwnO1xuXG4gICAgbmV3IHF1aWNrc2lnaHQuQ2ZuUmVmcmVzaFNjaGVkdWxlKHRoaXMsICdBbmFseXRpY3NSZWZyZXNoU2NoZWR1bGUnLCB7XG4gICAgICBhd3NBY2NvdW50SWQ6IGFjY291bnRJZCxcbiAgICAgIGRhdGFTZXRJZDogYW5hbHl0aWNzRGF0YXNldC5kYXRhU2V0SWQhLFxuICAgICAgc2NoZWR1bGU6IHtcbiAgICAgICAgc2NoZWR1bGVJZDogJ2FuYWx5dGljcy1ob3VybHktcmVmcmVzaCcsXG4gICAgICAgIHJlZnJlc2hUeXBlOiAnRlVMTF9SRUZSRVNIJyxcbiAgICAgICAgc2NoZWR1bGVGcmVxdWVuY3k6IHtcbiAgICAgICAgICBpbnRlcnZhbDogJ0hPVVJMWScsXG4gICAgICAgIH0sXG4gICAgICAgIHN0YXJ0QWZ0ZXJEYXRlVGltZTogbmV3IERhdGUoKS50b0lTT1N0cmluZygpLFxuICAgICAgfSxcbiAgICB9KTtcblxuICAgIG5ldyBxdWlja3NpZ2h0LkNmblJlZnJlc2hTY2hlZHVsZSh0aGlzLCAnSW52b2NhdGlvbnNSZWZyZXNoU2NoZWR1bGUnLCB7XG4gICAgICBhd3NBY2NvdW50SWQ6IGFjY291bnRJZCxcbiAgICAgIGRhdGFTZXRJZDogaW52b2NhdGlvbnNEYXRhc2V0LmRhdGFTZXRJZCEsXG4gICAgICBzY2hlZHVsZToge1xuICAgICAgICBzY2hlZHVsZUlkOiAnaW52b2NhdGlvbnMtaG91cmx5LXJlZnJlc2gnLFxuICAgICAgICByZWZyZXNoVHlwZTogJ0ZVTExfUkVGUkVTSCcsXG4gICAgICAgIHNjaGVkdWxlRnJlcXVlbmN5OiB7XG4gICAgICAgICAgaW50ZXJ2YWw6ICdIT1VSTFknLFxuICAgICAgICB9LFxuICAgICAgICBzdGFydEFmdGVyRGF0ZVRpbWU6IG5ldyBEYXRlKCkudG9JU09TdHJpbmcoKSxcbiAgICAgIH0sXG4gICAgfSk7XG5cbiAgICBuZXcgcXVpY2tzaWdodC5DZm5SZWZyZXNoU2NoZWR1bGUodGhpcywgJ0NvbnZlcnNhdGlvbnNSZWZyZXNoU2NoZWR1bGUnLCB7XG4gICAgICBhd3NBY2NvdW50SWQ6IGFjY291bnRJZCxcbiAgICAgIGRhdGFTZXRJZDogY29udmVyc2F0aW9uc0RhdGFzZXQuZGF0YVNldElkISxcbiAgICAgIHNjaGVkdWxlOiB7XG4gICAgICAgIHNjaGVkdWxlSWQ6ICdjb252ZXJzYXRpb25zLWhvdXJseS1yZWZyZXNoJyxcbiAgICAgICAgcmVmcmVzaFR5cGU6ICdGVUxMX1JFRlJFU0gnLFxuICAgICAgICBzY2hlZHVsZUZyZXF1ZW5jeToge1xuICAgICAgICAgIGludGVydmFsOiAnSE9VUkxZJyxcbiAgICAgICAgfSxcbiAgICAgICAgc3RhcnRBZnRlckRhdGVUaW1lOiBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCksXG4gICAgICB9LFxuICAgIH0pO1xuXG4gICAgLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuICAgIC8vIE91dHB1dHNcbiAgICAvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5cbiAgICBuZXcgY2RrLkNmbk91dHB1dCh0aGlzLCAnTG9nQnVja2V0TmFtZScsIHtcbiAgICAgIHZhbHVlOiB0aGlzLmxvZ0J1Y2tldC5idWNrZXROYW1lLFxuICAgICAgZGVzY3JpcHRpb246ICdTMyBidWNrZXQgZm9yIEJlZHJvY2sgaW52b2NhdGlvbiBsb2dzJyxcbiAgICB9KTtcblxuICAgIG5ldyBjZGsuQ2ZuT3V0cHV0KHRoaXMsICdBdGhlbmFSZXN1bHRzQnVja2V0TmFtZScsIHtcbiAgICAgIHZhbHVlOiB0aGlzLmF0aGVuYVJlc3VsdHNCdWNrZXQuYnVja2V0TmFtZSxcbiAgICAgIGRlc2NyaXB0aW9uOiAnUzMgYnVja2V0IGZvciBBdGhlbmEgcXVlcnkgcmVzdWx0cycsXG4gICAgfSk7XG5cbiAgICBuZXcgY2RrLkNmbk91dHB1dCh0aGlzLCAnR2x1ZURhdGFiYXNlTmFtZScsIHtcbiAgICAgIHZhbHVlOiAnYmVkcm9ja19sb2dzX2RiJyxcbiAgICAgIGRlc2NyaXB0aW9uOiAnR2x1ZSBkYXRhYmFzZSBuYW1lIGZvciBBdGhlbmEgcXVlcmllcycsXG4gICAgfSk7XG5cbiAgICBuZXcgY2RrLkNmbk91dHB1dCh0aGlzLCAnQXRoZW5hV29ya2dyb3VwTmFtZScsIHtcbiAgICAgIHZhbHVlOiBhdGhlbmFXb3JrZ3JvdXAubmFtZSEsXG4gICAgICBkZXNjcmlwdGlvbjogJ0F0aGVuYSB3b3JrZ3JvdXAgbmFtZScsXG4gICAgfSk7XG5cbiAgICBuZXcgY2RrLkNmbk91dHB1dCh0aGlzLCAnUXVpY2tTaWdodERhdGFTb3VyY2VJZCcsIHtcbiAgICAgIHZhbHVlOiBxdWlja1NpZ2h0RGF0YVNvdXJjZS5kYXRhU291cmNlSWQhLFxuICAgICAgZGVzY3JpcHRpb246ICdRdWlja1NpZ2h0IEF0aGVuYSBkYXRhIHNvdXJjZSBJRCcsXG4gICAgfSk7XG5cbiAgICBuZXcgY2RrLkNmbk91dHB1dCh0aGlzLCAnUG9zdERlcGxveW1lbnRJbnN0cnVjdGlvbnMnLCB7XG4gICAgICB2YWx1ZTogYFxuQWZ0ZXIgZGVwbG95bWVudDpcbjEuIFJ1biB0aGUgbmFtZWQgcXVlcmllcyBpbiBBdGhlbmEgdG8gY3JlYXRlIHZpZXdzIChjcmVhdGVfYmVkcm9ja19hbmFseXRpY3NfdmlldywgY3JlYXRlX2NvbnZlcnNhdGlvbl92aWV3KVxuMi4gVHJpZ2dlciBpbml0aWFsIFNQSUNFIHJlZnJlc2ggZm9yIGVhY2ggZGF0YXNldFxuMy4gQ3JlYXRlIFF1aWNrU2lnaHQgQW5hbHlzaXMgYW5kIERhc2hib2FyZCB1c2luZyB0aGUgZGF0YXNldHNcbiAgICAgIGAsXG4gICAgICBkZXNjcmlwdGlvbjogJ1Bvc3QtZGVwbG95bWVudCBpbnN0cnVjdGlvbnMnLFxuICAgIH0pO1xuICB9XG59XG4iXX0=