# Azure インフラの構成

リポジトリ直下で `azd up` を実行すると、[azure.yaml](../azure.yaml) のワークフローが `provision` を呼び出します。選択中の環境の `.local/<環境名>/params.local.json` を検証し、[main.bicepparam](main.bicepparam) と [main.bicep](main.bicep) で `phase` に対応する Azure リソースを配備します。[構築手順](../docs/setup/README.md)

| 場所 | 役割 |
| --- | --- |
| [params/](../params/) | 配備する人が指定する値の記入例。公開例は `dev.example.json`、`stg.example.json`、`prod.example.json`、入力規則は [params.schema.json](../params/params.schema.json)。 |
| [config/](config/) | `configFile` で選ぶ環境の標準設定。[dev](config/dev.json)・[stg](config/stg.json)・[prod](config/prod.json) の `capacityProfile` が容量のプロファイルを選ぶ。[設定スキーマ](config/options.schema.json) |
| [config/capacity/](config/capacity/) | サービス別の共通値と環境別の差分。[Container Apps](config/capacity/container-apps.json)・[PostgreSQL](config/capacity/postgresql.json)・[ACR](config/capacity/container-registry.json)・[容量スキーマ](config/capacity/capacity.schema.json) |
| [modules/network/](modules/network/) | VNet、Container Apps・PostgreSQL 用の委任サブネット、PostgreSQL の Private DNS ゾーンと VNet リンク。 |
| [modules/container-apps/](modules/container-apps/) | Container Apps 環境とログの接続、公開ゲートウェイ、内部 Web・API・ワーカー、DB 移行ジョブ。 |
| [modules/services/](modules/services/) | PostgreSQL、ACR と pull 用 ID、Key Vault。基盤の依存関係は [foundation.bicep](modules/foundation.bicep) が組み立てる。 |
| [bicep/](bicep/README.md) | 従来のリソースグループ単位の配備入口と iPhone 検証用の資材。 |

新規環境では [dev の入力例](../params/dev.example.json) などをコピーします。`schemaVersion: 2` の `foundation` は `rg-<environmentName>-<productName>-svc` を作成し、後続の `gateway`・`migration`・`apps` もこの RG を使います。`productName` と `environmentName` は更新時も同じ値を使います。いずれかを変えると配備先の名前が変わります。`configFile` は各サービスの容量設定を選びます。

VNet に割り当てる IPv4 CIDR を `network.addressSpaces` に、用途別の CIDR を `network.subnetPrefixes.containers` と `network.subnetPrefixes.postgres` に指定します。配備前のフックがアドレス境界、VNet への包含、範囲の重複、サブネットサイズを検証します。[ネットワークの定義](modules/network/network.bicep)

すでに稼働中の `schemaVersion: 1` の環境は、明示した既存 RG・リソース名・従来の CIDR 入力で引き続き更新できます。[入力スキーマ](../params/params.schema.json)
