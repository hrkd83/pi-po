# 1. 配備先とイメージを用意する

## azd の環境と入力ファイル

[第0章](00-public-dns.md)で決めた公開ホスト名を、以下で用意するローカル入力の `publicHostname` に記入します。`environmentDomain` は内部の Web・API に接続するための ACA 環境の既定ドメインです。

配備端末の PowerShell 7.4 以降（`pwsh`）、Azure CLI（`az`）、Azure Developer CLI（`azd`）を使います。Windows に導入済みのツールは `pwsh --version`、`az version`、`azd version` で確認できます。pi-po のリポジトリ直下で、この配備先の azd 環境と入力を準備します。以下は dev の例です。同じ構築手順を stg と prod にも使えます。[Azure Developer CLI](https://learn.microsoft.com/azure/developer/azure-developer-cli/install-azd)

| 場所 | 入れるもの | 編集するタイミング |
| --- | --- | --- |
| [params/](../../params/)・[入力スキーマ](../../params/params.schema.json) | 新規構築用の入力例。製品名、環境名、IP 計画、イメージ、配備段階の記入欄 | 初回に該当する例をコピーします。 |
| `.local/<azd環境名>/params.local.json` | 今回使うサブスクリプション、製品名・環境名、CIDR、リソース ID、ダイジェスト、`phase` など | 配備する人が記入し、段階やリリースが変わるときに更新します。 |
| [infra/config/](../../infra/config/) | dev・stg・prod の標準SKU、ストレージ、CPU・メモリ、レプリカ数 | 環境の標準サイズを見直すときに更新します。`configFile` で容量設定を選びます。 |

配備先のサブスクリプションにアクセスできるアカウントで、`az` と `azd` の両方にサインインします。すでにサインインしている場合は、そのセッションを使えます。

```powershell
az login
azd auth login
azd env new dev
New-Item -ItemType Directory -Force .local/dev | Out-Null
if (!(Test-Path .local/dev/params.local.json)) {
  $example = Get-Content -Raw params/dev.example.json | ConvertFrom-Json -AsHashtable
  $example['$schema'] = '../../params/params.schema.json'
  $example | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 .local/dev/params.local.json
}
```

既存の azd 環境に戻るときは `azd env select dev` を使います。新規構築では `schemaVersion: 2` の公開例を使い、最初に `subscriptionId`、`location`、`productName`、`environmentName`、ネットワークを記入します。イメージと接続先は基盤ができてから記入します。`configFile` は公開 `params/` を起点にした参照で、dev の例は `../infra/config/dev.json` です。次のコマンドでローカル入力と同じサブスクリプション、リージョンを azd に指定します。

```powershell
$settings = Get-Content -Raw .local/dev/params.local.json | ConvertFrom-Json
azd env set AZURE_SUBSCRIPTION_ID $settings.subscriptionId
azd env set AZURE_LOCATION $settings.location
```

接続文字列、パスワード、秘密鍵は保護された保管先から実行セッションの `POCKET_*` 環境変数に渡します。`.local/` と azd の `.azure/` は Git と Docker の対象外です。

`azd up` と `azd provision` は、`preprovision` フックで全段階の入力を検証し、`phase` に応じて Bicep を適用します。ローカルで入力を検証するには `./scripts/deployment/validate-params.ps1 -ParamsFile .local/dev/params.local.json` を使います。配備にはサブスクリプションスコープで ARM デプロイを作成する権限と、対象RG内で該当リソースを操作する権限が必要です。新規の `foundation` ではサービス用 RG を作成する権限と、ACR のイメージ取得用 ID にロールを割り当てる権限も必要です。

## 基盤用リソースプロバイダーの登録

`foundation` では v1・v2 ともに、フックが azd の `AZURE_SUBSCRIPTION_ID` とローカル入力の `subscriptionId` の一致を確認し、次の7つのリソースプロバイダーをそのサブスクリプションで照会します。

| 基盤の用途 | リソースプロバイダー |
| --- | --- |
| VNet・プライベート DNS、PostgreSQL | `Microsoft.Network`、`Microsoft.DBforPostgreSQL` |
| Container Apps、Log Analytics | `Microsoft.App`、`Microsoft.OperationalInsights` |
| ACR、イメージ取得用 ID、API の OIDC 専用 ID（v2）、Key Vault | `Microsoft.ContainerRegistry`、`Microsoft.ManagedIdentity`、`Microsoft.KeyVault` |

未登録のものにだけ登録を要求し、登録中のものは完了を待ちます。7件すべてが `Registered` になると基盤の配備に進みます。登録には対象サブスクリプションで該当プロバイダーの `/register/action` 権限が必要です。権限不足や待機上限（30分）で停止した場合は、表示されたプロバイダーの状態と権限を確認して再実行します。[Azure リソースプロバイダーの登録](https://learn.microsoft.com/azure/azure-resource-manager/management/resource-providers-and-types#register-resource-provider)

## dev の初期サイズ

利用者は最大100人程度を想定し、平常時は下表の最小台数で稼働します。人数は登録者数の目安です。同時アクセス時の応答時間は配備後に測定します。

| リソース | dev の設定 |
| --- | --- |
| 公開ゲートウェイ・登録Web・管理Web | 各 0.25 vCPU / 0.5 GiB、各 1～2 レプリカ |
| API | 0.5 vCPU / 1 GiB、1～2 レプリカ |
| ワーカー | 0.25 vCPU / 0.5 GiB、1 レプリカ常駐 |
| DB移行ジョブ | 0.25 vCPU / 0.5 GiB、移行時に手動で実行 |
| PostgreSQL / ACR を新規作成する場合 | PostgreSQL 17 Burstable B1ms・32 GiB / ACR Basic |

## サービス用リソースグループとネットワークを準備する

新規の dev・stg・prod の入力例は `phase: "foundation"` から始まります。`environmentName` と `productName` が Azure リソースの名前を、`configFile` が容量を決めます。たとえば `environmentName: "dev"`、`productName: "pi-po"` なら、サービス用 RG は `rg-dev-pi-po-svc`、通常のリソース名の接頭辞は `dev-pi-po` です。DNS ゾーンの保管先は[第0章](00-public-dns.md)で選んだ DNS 用 RG です。

| ローカル入力 | 配備先で決める値 |
| --- | --- |
| `network.addressSpaces` | 専用 VNet に割り当てる IPv4 CIDR の配列。各範囲はネットワークアドレスから始め、範囲同士の重複を避けます。 |
| `network.subnetPrefixes.containers` | Container Apps 環境専用のサブネット。VNet の1つの範囲に収まる、プレフィックス長が 27 以下の CIDR を指定します。 |
| `network.subnetPrefixes.postgres` | PostgreSQL Flexible Server 専用のサブネット。VNet の1つの範囲に収まり、Container Apps と重ならない、プレフィックス長が 28 以下の CIDR を指定します。 |

実行セッションに `POCKET_DB_ADMIN_PASSWORD` を用意します。`azd provision --preview` はフックを実行しないため、初回のプレビューで未登録のプロバイダーがある場合は、先に同じフックを単独で実行します。次の例は pi-po の azd 環境 `dev` の入力を使い、必要な登録を行ってから変更予定を表示します。対象サブスクリプション、サービス用 RG、VNet と両サブネットの範囲を確認してから `azd up` を実行します。

```powershell
azd hooks run preprovision -e dev
azd provision --preview -e dev
azd up -e dev
```

基盤テンプレートはサービス用 RG に VNet、委任サブネット、PostgreSQL のプライベート DNS、DB、ACR、Container Apps 環境などを作成します。以後の `gateway`・`migration`・`apps` でも同じ製品名と環境名を使い、同じ RG に配備します。[基盤テンプレート](../../infra/modules/foundation.bicep)・[Container Apps 環境](../../infra/modules/container-apps/environment.bicep)

既存の `schemaVersion: 1` の環境を更新する場合は、元のローカル入力を使います。`resourceGroupName` で既存 RG を指定し、従来の `prefix` を維持します。v1 で基盤を再適用するときは `addressSpace`、`containerSubnetPrefix`、`databaseSubnetPrefix` を引き継ぎます。

## イメージと基盤の接続先を用意する

1. 基盤を作成したら、次の出力を `azd env get-value <出力名>` で取得し、対応するローカル入力に転記します。既存基盤から始める場合は、配備先の ACA 環境から ACR と PostgreSQL 17 に接続できることを確認し、同じ4項目にその環境の値を記入します。

   | 基盤の出力 | ローカル入力 |
   | --- | --- |
   | `PIPO_CONTAINER_ENVIRONMENT_ID` | `environmentId` |
   | `PIPO_CONTAINER_ENVIRONMENT_DOMAIN` | `environmentDomain` |
   | `PIPO_REGISTRY_SERVER` | `registryServer` |
   | `PIPO_REGISTRY_IDENTITY_ID` | `registryIdentityId` |

2. ACR への書き込み権限を用意し、同じリリースの Dockerfile の `gateway`、`registration`、`web`、`api-runtime` を Linux amd64 向けにビルドして格納します。各イメージのリポジトリ名とダイジェストを記録します。
3. イメージ取得用のユーザー割り当てマネージド ID（UAMI）に、ACR の権限モードに合う読み取り権限を付与します。レジストリの ARM audience トークンが有効であることを確認します。コンテナにはこの ID のリソース ID を `registryIdentityId` として渡します。[マネージド ID によるイメージ取得](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity-image-pull)
4. 第2章以降では、このローカル入力を使ってゲートウェイ、Web、API、ワーカー、移行ジョブを配備します。Web と API は同じ ACA 環境につなぎ、ゲートウェイはその既定ドメインで内部の Web と API に接続します。[ゲートウェイと両Webの入力](../../infra/modules/container-apps/frontend.bicep)・[API・ワーカー・移行ジョブの入力](../../infra/modules/container-apps/runtime.bicep)

DB移行結果と動作確認の記録は選択した環境の `.local/<azd環境名>/` に保存します。

GitHub Actions はビルドと検証を実行します。将来自動配備を追加する場合は、デプロイ専用 ID に GitHub OIDC のフェデレーション資格情報を設定し、対象リポジトリと Azure 側の操作権限を限定します。[GitHub Actions からの Azure ログイン](https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect)

[前の章](00-public-dns.md) · [目次](README.md) · [次の章](02-gateway.md)
