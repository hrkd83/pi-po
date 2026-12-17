# 1. 配備先とイメージを用意する

## azd の環境と入力ファイル

[第0章](00-public-dns.md)で決めた公開ホスト名を、以下で用意するローカル入力の `publicHostname` に記入します。`environmentDomain` は内部の Web・API に接続するための ACA 環境の既定ドメインです。

Azure Developer CLI（`azd`）と入力検証に使う PowerShell 7.4 以降（`pwsh`）を用意し、リポジトリ直下で作業します。以下は dev の例です。同じ構築手順を stg と prod にも使えます。[Azure Developer CLI](https://learn.microsoft.com/azure/developer/azure-developer-cli/install-azd)

| 場所 | 入れるもの | 編集するタイミング |
| --- | --- | --- |
| [params/](../../params/)・[入力スキーマ](../../params/params.schema.json) | 各環境の公開用入力例。配備先、アプリ名、イメージ、配備段階の記入欄 | 初回に該当する例をコピーします。 |
| `.local/<azd環境名>/params.local.json` | 今回使うサブスクリプション、RG、リソースID、ダイジェスト、`phase` など | 配備する人が記入し、段階やリリースが変わるときに更新します。 |
| [infra/config/](../../infra/config/) | dev・stg・prod の標準SKU、ストレージ、CPU・メモリ、レプリカ数 | 環境の標準サイズを見直すときに更新します。通常の配備では `configFile` で標準設定を選びます。 |

```powershell
azd auth login
azd env new dev
New-Item -ItemType Directory -Force .local/dev | Out-Null
if (!(Test-Path .local/dev/params.local.json)) {
  $example = Get-Content -Raw params/dev.example.json | ConvertFrom-Json -AsHashtable
  $example['$schema'] = '../../params/params.schema.json'
  $example | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 .local/dev/params.local.json
}
```

既存の azd 環境に戻るときは `azd env select dev` を使います。公開例の ID・名前・ホスト・ダイジェストを配備先の値に書き換えます。`configFile` は公開 `params/` を起点にした参照で、dev の例は `../infra/config/dev.json` です。次のコマンドでローカル入力と同じサブスクリプション、リージョンを azd に指定します。

```powershell
$settings = Get-Content -Raw .local/dev/params.local.json | ConvertFrom-Json
azd env set AZURE_SUBSCRIPTION_ID $settings.subscriptionId
azd env set AZURE_LOCATION $settings.location
```

接続文字列、パスワード、秘密鍵は保護された保管先から実行セッションの `POCKET_*` 環境変数に渡します。`.local/` と azd の `.azure/` は Git と Docker の対象外です。

`azd up` を実行すると、`preprovision` フックが選択中のローカル入力と設定を JSON Schema で検証し、Bicep が `phase` で指定したリソースを配備します。適用前に Azure の変更予定を確認する場合は `azd provision --preview` を使います。ローカルで入力を検証するには `./scripts/deployment/validate-params.ps1 -ParamsFile .local/dev/params.local.json` を使います。配備にはサブスクリプションスコープで ARM デプロイを作成する権限と、対象RG内で該当リソースを操作する権限が必要です。基盤を新設する場合は ACR のロール割り当ても行います。

## dev の初期サイズ

利用者は最大100人程度を想定し、平常時は下表の最小台数で稼働します。人数は登録者数の目安です。同時アクセス時の応答時間は配備後に測定します。

| リソース | dev の設定 |
| --- | --- |
| 公開ゲートウェイ・登録Web・管理Web | 各 0.25 vCPU / 0.5 GiB、各 1～2 レプリカ |
| API | 0.5 vCPU / 1 GiB、1～2 レプリカ |
| ワーカー | 0.25 vCPU / 0.5 GiB、1 レプリカ常駐 |
| DB移行ジョブ | 0.25 vCPU / 0.5 GiB、移行時に手動で実行 |
| PostgreSQL / ACR を新規作成する場合 | PostgreSQL 17 Burstable B1ms・32 GiB / ACR Basic |

## 基盤とイメージの準備

**既存の ACA 環境・ACR・PostgreSQL を使う場合**は、以下の4項目を確認して第2章へ進みます。**これらの基盤も作る場合**は、ローカルの JSON で `phase` を `foundation` にして、配備先で決めた `addressSpace`、`containerSubnetPrefix`、`databaseSubnetPrefix` を記入します。実行セッションに `POCKET_DB_ADMIN_PASSWORD` を用意し、`azd up` を実行します。基盤の作成先は指定した既存RGです。[基盤テンプレート](../../infra/modules/foundation.bicep)

基盤を作成した場合は `azd env get-value` に `PIPO_CONTAINER_ENVIRONMENT_ID`、`PIPO_CONTAINER_ENVIRONMENT_DOMAIN`、`PIPO_REGISTRY_SERVER`、`PIPO_REGISTRY_IDENTITY_ID` をそれぞれ指定し、結果を JSON の `environmentId`、`environmentDomain`、`registryServer`、`registryIdentityId` に転記します。既存基盤では同じ4項目に利用するリソースの値を記入します。

1. 配備先のサブスクリプションとリソースグループを選び、Azure Container Apps（ACA）環境を用意します。環境から Azure Container Registry（ACR）と PostgreSQL 17 に接続できることを確認します。閉域の既存リソースを使う場合は、すでにそれらへ接続できる環境を選びます。
2. ACR への書き込み権限を用意し、同じリリースの Dockerfile の `gateway`、`registration`、`web`、`api-runtime` を Linux amd64 向けにビルドして格納します。各イメージのリポジトリ名とダイジェストを記録します。
3. イメージ取得用のユーザー割り当てマネージド ID（UAMI）に、ACR の権限モードに合う読み取り権限を付与します。レジストリの ARM audience トークンが有効であることを確認します。コンテナにはこの ID のリソース ID を `registryIdentityId` として渡します。[マネージド ID によるイメージ取得](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity-image-pull)
4. 既存の ACA 環境、ACR、DBに合わせて `frontend.bicep` と `runtime.bicep` の入力を用意します。両モジュールに同じ環境IDとアプリ名の接頭辞を指定します。フロントエンドには ACA 環境の既定ドメインも指定します。[ゲートウェイと両Webの入力](../../infra/modules/container-apps/frontend.bicep)・[API・ワーカー・移行ジョブの入力](../../infra/modules/container-apps/runtime.bicep)

DB移行結果と動作確認の記録は選択した環境の `.local/<azd環境名>/` に保存します。

GitHub Actions はビルドと検証を実行します。将来自動配備を追加する場合は、デプロイ専用 ID に GitHub OIDC のフェデレーション資格情報を設定し、対象リポジトリと Azure 側の操作権限を限定します。[GitHub Actions からの Azure ログイン](https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect)

[前の章](00-public-dns.md) · [目次](README.md) · [次の章](02-gateway.md)
