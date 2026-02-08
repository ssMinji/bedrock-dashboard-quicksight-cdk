#!/usr/bin/env node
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
const cdk = __importStar(require("aws-cdk-lib"));
const bedrock_dashboard_cdk_stack_1 = require("../lib/bedrock-dashboard-cdk-stack");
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
new bedrock_dashboard_cdk_stack_1.BedrockDashboardCdkStack(app, 'BedrockDashboardStack', {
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
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiYmVkcm9jay1kYXNoYm9hcmQtY2RrLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsiYmVkcm9jay1kYXNoYm9hcmQtY2RrLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7O0FBQ0EsaURBQW1DO0FBQ25DLG9GQUE4RTtBQUU5RSxNQUFNLEdBQUcsR0FBRyxJQUFJLEdBQUcsQ0FBQyxHQUFHLEVBQUUsQ0FBQztBQUUxQiwyQ0FBMkM7QUFDM0Msa0JBQWtCO0FBQ2xCLDJDQUEyQztBQUUzQyxnQkFBZ0I7QUFDaEIsTUFBTSxZQUFZLEdBQUcsR0FBRyxDQUFDLElBQUksQ0FBQyxhQUFhLENBQUMsY0FBYyxDQUFDLElBQUksT0FBTyxDQUFDLEdBQUcsQ0FBQyxtQkFBbUIsQ0FBQztBQUMvRixNQUFNLFNBQVMsR0FBRyxHQUFHLENBQUMsSUFBSSxDQUFDLGFBQWEsQ0FBQyxXQUFXLENBQUMsSUFBSSxPQUFPLENBQUMsR0FBRyxDQUFDLGtCQUFrQixJQUFJLFdBQVcsQ0FBQztBQUV2RyxvQkFBb0I7QUFDcEIsd0dBQXdHO0FBQ3hHLE1BQU0sa0JBQWtCLEdBQUcsR0FBRyxDQUFDLElBQUksQ0FBQyxhQUFhLENBQUMsb0JBQW9CLENBQUMsSUFBSSxlQUFlLENBQUM7QUFDM0YsTUFBTSxpQkFBaUIsR0FBRyxHQUFHLENBQUMsSUFBSSxDQUFDLGFBQWEsQ0FBQyxtQkFBbUIsQ0FBQztJQUNuRSxzQkFBc0IsU0FBUyxJQUFJLFlBQVksaUJBQWlCLGtCQUFrQixFQUFFLENBQUM7QUFFdkYsMkNBQTJDO0FBQzNDLFdBQVc7QUFDWCwyQ0FBMkM7QUFFM0MsSUFBSSxzREFBd0IsQ0FBQyxHQUFHLEVBQUUsdUJBQXVCLEVBQUU7SUFDekQsR0FBRyxFQUFFO1FBQ0gsT0FBTyxFQUFFLFlBQVk7UUFDckIsTUFBTSxFQUFFLFNBQVM7S0FDbEI7SUFFRCxvQkFBb0I7SUFDcEIsaUJBQWlCLEVBQUUsaUJBQWlCO0lBQ3BDLGtCQUFrQixFQUFFLGtCQUFrQjtJQUV0QyxXQUFXO0lBQ1gsV0FBVyxFQUFFLDBFQUEwRTtJQUV2RixLQUFLO0lBQ0wsSUFBSSxFQUFFO1FBQ0osT0FBTyxFQUFFLGtCQUFrQjtRQUMzQixTQUFTLEVBQUUsS0FBSztLQUNqQjtDQUNGLENBQUMsQ0FBQyIsInNvdXJjZXNDb250ZW50IjpbIiMhL3Vzci9iaW4vZW52IG5vZGVcbmltcG9ydCAqIGFzIGNkayBmcm9tICdhd3MtY2RrLWxpYic7XG5pbXBvcnQgeyBCZWRyb2NrRGFzaGJvYXJkQ2RrU3RhY2sgfSBmcm9tICcuLi9saWIvYmVkcm9jay1kYXNoYm9hcmQtY2RrLXN0YWNrJztcblxuY29uc3QgYXBwID0gbmV3IGNkay5BcHAoKTtcblxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuLy8g7ISk7KCVICjrsLDtj6wg7KCEIOyImOyglSDtlYTsmpQpXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5cbi8vIEFXUyDqs4TsoJUgSUTsmYAg66as7KCEXG5jb25zdCBhd3NBY2NvdW50SWQgPSBhcHAubm9kZS50cnlHZXRDb250ZXh0KCdhd3NBY2NvdW50SWQnKSB8fCBwcm9jZXNzLmVudi5DREtfREVGQVVMVF9BQ0NPVU5UO1xuY29uc3QgYXdzUmVnaW9uID0gYXBwLm5vZGUudHJ5R2V0Q29udGV4dCgnYXdzUmVnaW9uJykgfHwgcHJvY2Vzcy5lbnYuQ0RLX0RFRkFVTFRfUkVHSU9OIHx8ICd1cy1lYXN0LTEnO1xuXG4vLyBRdWlja1NpZ2h0IOyCrOyaqeyekCDsoJXrs7Rcbi8vIO2ZleyduCDrsKnrspU6IGF3cyBxdWlja3NpZ2h0IGxpc3QtdXNlcnMgLS1hd3MtYWNjb3VudC1pZCA8QUNDT1VOVF9JRD4gLS1uYW1lc3BhY2UgZGVmYXVsdCAtLXJlZ2lvbiB1cy1lYXN0LTFcbmNvbnN0IHF1aWNrU2lnaHRVc2VyTmFtZSA9IGFwcC5ub2RlLnRyeUdldENvbnRleHQoJ3F1aWNrU2lnaHRVc2VyTmFtZScpIHx8ICdBZG1pbi9zc21pbmppJztcbmNvbnN0IHF1aWNrU2lnaHRVc2VyQXJuID0gYXBwLm5vZGUudHJ5R2V0Q29udGV4dCgncXVpY2tTaWdodFVzZXJBcm4nKSB8fFxuICBgYXJuOmF3czpxdWlja3NpZ2h0OiR7YXdzUmVnaW9ufToke2F3c0FjY291bnRJZH06dXNlci9kZWZhdWx0LyR7cXVpY2tTaWdodFVzZXJOYW1lfWA7XG5cbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIFN0YWNrIOyDneyEsVxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuXG5uZXcgQmVkcm9ja0Rhc2hib2FyZENka1N0YWNrKGFwcCwgJ0JlZHJvY2tEYXNoYm9hcmRTdGFjaycsIHtcbiAgZW52OiB7XG4gICAgYWNjb3VudDogYXdzQWNjb3VudElkLFxuICAgIHJlZ2lvbjogYXdzUmVnaW9uXG4gIH0sXG5cbiAgLy8gUXVpY2tTaWdodCDsgqzsmqnsnpAg7ISk7KCVXG4gIHF1aWNrU2lnaHRVc2VyQXJuOiBxdWlja1NpZ2h0VXNlckFybixcbiAgcXVpY2tTaWdodFVzZXJOYW1lOiBxdWlja1NpZ2h0VXNlck5hbWUsXG5cbiAgLy8gU3RhY2sg7ISk66qFXG4gIGRlc2NyaXB0aW9uOiAnQmVkcm9jayBBUEkgTW9uaXRvcmluZyBEYXNoYm9hcmQgLSBTMywgQXRoZW5hLCBRdWlja1NpZ2h0IGluZnJhc3RydWN0dXJlJyxcblxuICAvLyDtg5zqt7hcbiAgdGFnczoge1xuICAgIFByb2plY3Q6ICdCZWRyb2NrRGFzaGJvYXJkJyxcbiAgICBNYW5hZ2VkQnk6ICdDREsnLFxuICB9LFxufSk7XG4iXX0=