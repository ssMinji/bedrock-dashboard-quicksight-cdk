#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { BedrockDashboardCdkStack } from '../lib/bedrock-dashboard-cdk-stack';

const app = new cdk.App();

// ========================================
// 설정 (배포 전 수정 필요)
// ========================================

// AWS 계정 ID와 리전
const awsAccountId = app.node.tryGetContext('awsAccountId') || process.env.CDK_DEFAULT_ACCOUNT;
const awsRegion = app.node.tryGetContext('awsRegion') || process.env.CDK_DEFAULT_REGION || 'us-east-1';

// QuickSight 사용자 정보
// 확인 방법: aws quicksight list-users --aws-account-id <ACCOUNT_ID> --namespace default --region us-east-1
const quickSightUserName = app.node.tryGetContext('quickSightUserName') || 'Admin/ssminji';
const quickSightUserArn = app.node.tryGetContext('quickSightUserArn') ||
  `arn:aws:quicksight:${awsRegion}:${awsAccountId}:user/default/${quickSightUserName}`;

// ========================================
// Stack 생성
// ========================================

new BedrockDashboardCdkStack(app, 'BedrockDashboardStack', {
  env: {
    account: awsAccountId,
    region: awsRegion
  },

  // QuickSight 사용자 설정
  quickSightUserArn: quickSightUserArn,
  quickSightUserName: quickSightUserName,

  // Stack 설명
  description: 'Bedrock API Monitoring Dashboard - S3, Athena, QuickSight infrastructure',

  // 태그
  tags: {
    Project: 'BedrockDashboard',
    ManagedBy: 'CDK',
  },
});
