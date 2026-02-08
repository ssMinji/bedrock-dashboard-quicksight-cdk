import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as glue from 'aws-cdk-lib/aws-glue';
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
export declare class BedrockDashboardCdkStack extends cdk.Stack {
    readonly logBucket: s3.Bucket;
    readonly athenaResultsBucket: s3.Bucket;
    readonly glueDatabase: glue.CfnDatabase;
    constructor(scope: Construct, id: string, props: BedrockDashboardStackProps);
}
