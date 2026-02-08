# AWS Bedrock Monitoring Dashboard CDK

[![CDK](https://img.shields.io/badge/AWS%20CDK-v2-orange)](https://aws.amazon.com/cdk/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

AWS Bedrock API 호출을 모니터링하는 대시보드 인프라를 한 번에 배포하는 CDK 프로젝트입니다.

S3, Glue, Athena, QuickSight를 활용하여 Bedrock API 사용량, 비용, 대화 내역을 실시간으로 분석할 수 있습니다.

## Dashboard Example

![Bedrock Monitoring Dashboard](docs/images/dashboard-example.png)

**대시보드 구성 요소:**
- **KPI Cards**: 총 비용, 평균 토큰 수, 총 요청 수
- **Pie Chart**: 모델별 호출 횟수 (Haiku vs Opus)
- **Heat Map**: 요일/시간대별 API 호출 분포
- **Conversation Table**: 사용자/LLM 대화 내역
- **Bar Chart**: 사용자별 비용
- **Scatter Plot**: 일자별 모델별 총 비용

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                                                                     │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────────┐  │
│  │ Bedrock  │───▶│    S3    │───▶│  Athena  │───▶│  QuickSight  │  │
│  │   API    │    │  (Logs)  │    │  (Query) │    │ (Dashboard)  │  │
│  └──────────┘    └──────────┘    └──────────┘    └──────────────┘  │
│                        │              │                  │          │
│                        ▼              ▼                  ▼          │
│                   JSON Logs     Glue Catalog      SPICE (Cache)    │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

## Features

- **자동 로그 수집**: Bedrock Model Invocation Logging 자동 설정
- **비용 분석**: 모델별 토큰 사용량 및 예상 비용 계산
- **대화 분석**: API 요청/응답 대화 내역 조회
- **실시간 대시보드**: SPICE 기반 1시간 단위 자동 새로고침
- **Infrastructure as Code**: CDK로 전체 인프라 일괄 배포/관리

## Resources Created

| Service | Resource | Description |
|---------|----------|-------------|
| **S3** | `bedrock-invocation-logs-{accountId}` | Bedrock API 로그 저장 (90일 보관) |
| **S3** | `bedrock-athena-results-{accountId}` | Athena 쿼리 결과 저장 (7일 보관) |
| **Glue** | `bedrock_logs_db` | Athena용 데이터 카탈로그 |
| **Glue** | `bedrock_invocations` | API 호출 로그 테이블 |
| **Glue** | `bedrock_messages` | 대화 메시지 테이블 |
| **Athena** | `bedrock-analytics-workgroup` | 쿼리 워크그룹 |
| **Athena** | `bedrock_analytics` | 비용/토큰 분석 뷰 |
| **Athena** | `conversation_view` | 대화 히스토리 뷰 |
| **QuickSight** | DataSource, Datasets x3 | 대시보드 데이터 소스 |

## Prerequisites

- [AWS CLI](https://aws.amazon.com/cli/) v2 설치 및 프로필 설정
- [Node.js](https://nodejs.org/) 18.x 이상
- [AWS CDK](https://aws.amazon.com/cdk/) CLI v2: `npm install -g aws-cdk`
- AWS 계정에 **QuickSight Enterprise** 구독 활성화

## Quick Start

### 1. Clone & Install

```bash
git clone https://github.com/your-username/bedrock-dashboard-cdk.git
cd bedrock-dashboard-cdk
npm install
```

### 2. Configure

`cdk.json`의 context 섹션을 본인 환경에 맞게 수정합니다:

```json
{
  "context": {
    "awsAccountId": "123456789012",
    "awsRegion": "us-east-1",
    "quickSightUserName": "Admin/your-username"
  }
}
```

<details>
<summary>QuickSight 사용자 이름 확인 방법</summary>

```bash
aws quicksight list-users \
  --aws-account-id <ACCOUNT_ID> \
  --namespace default \
  --region us-east-1
```

출력 예시:
```json
{
  "UserList": [
    {
      "UserName": "Admin/ssminji",
      "Arn": "arn:aws:quicksight:us-east-1:123456789012:user/default/Admin/ssminji"
    }
  ]
}
```

</details>

### 3. Bootstrap (First time only)

```bash
npx cdk bootstrap aws://<ACCOUNT_ID>/<REGION> --profile <PROFILE>
```

### 4. Deploy

```bash
# Preview changes
npx cdk diff --profile <PROFILE>

# Deploy stack
npx cdk deploy --profile <PROFILE>
```

### 5. Post-deployment Setup

Athena 뷰 생성 및 SPICE 초기 새로고침:

```bash
chmod +x scripts/post-deploy.sh
./scripts/post-deploy.sh <PROFILE> <REGION>

# Example
./scripts/post-deploy.sh ssminji-genai us-east-1
```

## Dashboard Setup

스택 배포 후 QuickSight 콘솔에서 대시보드를 생성합니다.

### 1. QuickSight 콘솔 접속

https://quicksight.aws.amazon.com/

### 2. 새 분석(Analysis) 생성

3개의 데이터셋을 추가합니다:
- **Bedrock Analytics** - 비용/토큰 분석용
- **Bedrock Invocations** - API 호출 상세
- **Bedrock Conversations** - 대화 내역

### 3. 권장 시각화 구성

| Visual Type | Dataset | Configuration |
|-------------|---------|---------------|
| **KPI** | Analytics | Value: `SUM(estimated_cost_usd)` |
| **KPI** | Analytics | Value: `COUNT(DISTINCT requestId)` |
| **Line Chart** | Analytics | X: `event_time`, Y: Count |
| **Pie Chart** | Analytics | Group: `model_family`, Value: Count |
| **Heat Map** | Analytics | Rows: `day_of_week`, Cols: `event_hour` |
| **Table** | Conversations | Columns: `role`, `message_text` |

## Cost Estimation

| Service | Estimated Cost |
|---------|----------------|
| S3 Storage | ~$0.023/GB/month |
| Athena Queries | $5/TB scanned |
| QuickSight | $18-24/user/month (Enterprise) |
| SPICE | $0.38/GB/month |

> 💡 일반적인 사용량 기준 월 $20-50 예상

## Customization

### 모델별 비용 단가 수정

`lib/bedrock-dashboard-cdk-stack.ts`의 `estimated_cost_usd` CASE 문에서 모델별 단가를 수정할 수 있습니다:

```sql
CASE
  WHEN modelId LIKE '%claude-opus-4%' THEN
    (input_tokens * 15.0 / 1000000) + (output_tokens * 75.0 / 1000000)
  WHEN modelId LIKE '%claude-sonnet%' THEN
    (input_tokens * 3.0 / 1000000) + (output_tokens * 15.0 / 1000000)
  -- Add more models...
END
```

### SPICE 새로고침 주기 변경

기본값은 1시간입니다. `lib/bedrock-dashboard-cdk-stack.ts`에서 수정:

```typescript
scheduleFrequency: {
  interval: 'HOURLY',  // DAILY, WEEKLY, MONTHLY
}
```

## Troubleshooting

<details>
<summary>SPICE 새로고침 실패</summary>

**원인**: Athena 뷰가 생성되지 않았거나 데이터가 없음

**해결**:
1. `post-deploy.sh` 스크립트 실행 확인
2. Athena 콘솔에서 뷰 존재 여부 확인
3. S3 버킷에 로그 데이터 존재 확인

</details>

<details>
<summary>대시보드에 데이터가 없음</summary>

**원인**: Bedrock 로깅이 활성화되지 않았거나 API 호출이 없음

**해결**:
1. AWS Bedrock 콘솔에서 Model Invocation Logging 확인
2. S3 버킷에 로그 파일이 적재되고 있는지 확인
3. Athena에서 직접 쿼리하여 데이터 확인:
   ```sql
   SELECT COUNT(*) FROM bedrock_logs_db.bedrock_invocations
   ```

</details>

<details>
<summary>QuickSight 권한 오류</summary>

**원인**: QuickSight 사용자 ARN이 잘못됨

**해결**:
1. `cdk.json`의 `quickSightUserName` 값 확인
2. `aws quicksight list-users` 명령으로 정확한 사용자 이름 확인

</details>

## Clean Up

```bash
# Destroy stack
npx cdk destroy --profile <PROFILE>

# Note: Log bucket (RETAIN policy) must be deleted manually
aws s3 rb s3://bedrock-invocation-logs-<ACCOUNT_ID> --force --profile <PROFILE>
```

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## References

- [AWS Bedrock Model Invocation Logging](https://docs.aws.amazon.com/bedrock/latest/userguide/model-invocation-logging.html)
- [Amazon Athena User Guide](https://docs.aws.amazon.com/athena/latest/ug/)
- [Amazon QuickSight User Guide](https://docs.aws.amazon.com/quicksight/latest/user/)
- [AWS CDK Developer Guide](https://docs.aws.amazon.com/cdk/latest/guide/)
