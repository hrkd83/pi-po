# Azure インフラの構成

リポジトリ直下で `azd up` を実行すると、[azure.yaml](../azure.yaml) のワークフローが `provision` を呼び出します。選択中の環境の `.local/<環境名>/params.local.json` を検証し、[main.bicepparam](main.bicepparam) と [main.bicep](main.bicep) で `phase` に対応する Azure リソースを配備します。[構築手順](../docs/setup/README.md)

| 場所 | 役割 |
| --- | --- |
| [params/](../params/) | 配備する人が指定する値の記入例。公開例は `dev.example.json`、`stg.example.json`、`prod.example.json`、入力規則は [params.schema.json](../params/params.schema.json)。 |
| [config/](config/) | `configFile` で選ぶ環境の標準設定。[dev](config/dev.json)・[stg](config/stg.json)・[prod](config/prod.json) の `capacityProfile` が容量のプロファイルを選ぶ。[設定スキーマ](config/options.schema.json) |
| [config/capacity/](config/capacity/) | サービス別の共通値と環境別の差分。[Container Apps](config/capacity/container-apps.json)・[PostgreSQL](config/capacity/postgresql.json)・[ACR](config/capacity/container-registry.json)・[容量スキーマ](config/capacity/capacity.schema.json) |
| [modules/](modules/) | [Container Apps](modules/container-apps/)・[ネットワーク](modules/network/)・[Azure サービス](modules/services/) の Bicep。 |
| [bicep/](bicep/README.md) | 従来のリソースグループ単位の配備入口と iPhone 検証用の資材。 |

通常の配備では、入力例をコピーして配備先の値を記入します。SKU やレプリカ数を環境の標準として改定するときは `config/capacity/` の該当サービスを更新します。配備前には azd のフックがローカルの入力・環境設定・容量設定をスキーマと照合します。
