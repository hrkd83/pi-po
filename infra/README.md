# Azure インフラの構成

リポジトリ直下で `azd up` を実行すると、[azure.yaml](../azure.yaml) のワークフローが `provision` を呼び出します。選択中の環境の `.local/<環境名>/params.local.json` を検証し、[main.bicepparam](main.bicepparam) と [main.bicep](main.bicep) で `phase` に対応する Azure リソースを配備します。[構築手順](../docs/setup/README.md)

| 場所 | 役割 |
| --- | --- |
| [params/](../params/) | 配備する人が指定する値の記入例。公開例は `dev.example.json`、`stg.example.json`、`prod.example.json`、入力規則は [params.schema.json](../params/params.schema.json)。 |
| [config/](config/) | `configFile` で選ぶ環境の標準設定。[dev](config/dev.json)・[stg](config/stg.json)・[prod](config/prod.json) の `capacityProfile` が容量のプロファイルを選ぶ。[設定スキーマ](config/options.schema.json) |
| [config/capacity/](config/capacity/) | サービス別の共通値と環境別の差分。[Container Apps](config/capacity/container-apps.json)・[PostgreSQL](config/capacity/postgresql.json)・[ACR](config/capacity/container-registry.json)・[容量スキーマ](config/capacity/capacity.schema.json) |
| [modules/network/](modules/network/) | VNet、Container Apps・PostgreSQL 用の委任サブネット、PostgreSQL の Private DNS ゾーンと VNet リンク。 |
| [modules/container-apps/](modules/container-apps/) | Container Apps 環境とログの接続、公開ゲートウェイ、内部 Web・API・ワーカー、DB 移行ジョブ。 |
| [modules/services/](modules/services/) | PostgreSQL、ACR と pull 用 ID、Key Vault、API の OIDC 専用 ID。[main.bicep](main.bicep) が v2 基盤で [foundation.bicep](modules/foundation.bicep) と [OIDC 専用 ID](modules/services/api-oidc-identity.bicep) を同じ RG に配備する。 |
| [bicep/](bicep/README.md) | 従来のリソースグループ単位の配備入口と iPhone 検証用の資材。 |

新規環境では [dev の入力例](../params/dev.example.json) などをコピーします。`schemaVersion: 2` の `foundation` は `rg-<environmentName>-<productName>-svc` を作成し、後続の `gateway`・`migration`・`apps` もこの RG を使います。`productName` と `environmentName` は更新時も同じ値を使います。いずれかを変えると配備先の名前が変わります。`configFile` は各サービスの容量設定を選びます。

VNet に割り当てる IPv4 CIDR を `network.addressSpaces` に、用途別の CIDR を `network.subnetPrefixes.containers` と `network.subnetPrefixes.postgres` に指定します。配備前のフックがアドレス境界、VNet への包含、範囲の重複、サブネットサイズを検証します。[ネットワークの定義](modules/network/network.bicep)

すでに稼働中の `schemaVersion: 1` の環境は、明示した既存 RG・リソース名・従来の CIDR 入力で引き続き更新できます。[入力スキーマ](../params/params.schema.json)

## 既存の v2 基盤に API 専用 ID だけを追加する

新規の v2 基盤では `foundation` が `id-<environmentName>-<productName>-api-oidc` を作成します。既存基盤では、リポジトリ直下から PowerShell で同じモジュールを単独で配備できます。ローカルの `phase` は変更しません。次の例は dev の入力を使います。

```powershell
$settings = ./scripts/deployment/validate-params.ps1 -ParamsFile .local/dev/params.local.json -PassThru
if ($settings.schemaVersion -ne 2) { throw 'Expected v2 settings.' }
$prefix = "$($settings.environmentName)-$($settings.productName)"
$target = @(
    '--subscription', $settings.subscriptionId, '--resource-group', "rg-$prefix-svc",
    '--name', "$prefix-api-oidc-identity", '--mode', 'Incremental',
    '--template-file', 'infra/modules/services/api-oidc-identity.bicep',
    '--parameters', "prefix=$prefix", "location=$($settings.location)"
)
az deployment group what-if @target --exclude-change-types Ignore
```

変更予定が専用 ID の作成だけであることを確認したら、同じセッションで `az deployment group create @target --query properties.outputs` を実行します。出力は `resourceId`、`clientId`、`principalId` です。このモジュールは Azure ロールの付与、Container App への割り当て、Entra 側のフェデレーション資格情報の登録は行いません。[Entra の登録手順](../docs/setup/03-entra.md)

## v2 の `apps` でフェデレーション資格情報（FIC）を使う

[Entra の Web アプリに FIC を登録](../docs/setup/03-entra.md)し、`.local/<環境名>/params.local.json` に次の値を指定します。UAMI は API 専用のユーザー割り当てマネージド ID です。

| 入力 | 使用する値 |
| --- | --- |
| `entraClientId` | Entra の Web アプリのアプリケーション ID |
| `apiOidcIdentityId` | UAMI のリソース ID。`foundation` の `PIPO_API_OIDC_IDENTITY_ID`（単独配備時は `resourceId`） |
| `apiOidcClientId` | UAMI のクライアント ID。`foundation` の `PIPO_API_OIDC_CLIENT_ID`（単独配備時は `clientId`） |

FIC の Subject には `PIPO_API_OIDC_PRINCIPAL_ID`（単独配備時は `principalId`）を使います。`apps` は専用 UAMI を API だけに割り当て、`apiOidcClientId` を `ENTRA_MANAGED_IDENTITY_CLIENT_ID` として API に渡します。ACR からのイメージ取得には引き続き `registryIdentityId` を使います。

FIC を選ぶ場合は `POCKET_ENTRA_CLIENT_PEM` と `POCKET_ENTRA_CLIENT_SECRET` を未設定にします。従来の証明書方式またはシークレット方式を使う場合は `apiOidcIdentityId` と `apiOidcClientId` を省略し、対応する環境変数だけを設定してください。[アプリの配備手順](../docs/setup/04-deploy.md)
