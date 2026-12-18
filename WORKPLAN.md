# 今後の作業リスト

- [ ] **次回の正式配備に向けて、Azure リソースの命名を見直す。** 現在の dev 環境はそのまま運用し、次回配備用の Bicep 資材を改修する。
  - `environmentName` と `productName` から名前を生成する仕組みを活かし、リソースの種類に応じて Azure 推奨の略称を先頭に付ける。例は Key Vault の `kv-`、ユーザー割り当てマネージド ID の `id-`、Container Apps 環境の `cae-`、仮想ネットワークの `vnet-`。[Azure リソースの推奨略称](https://learn.microsoft.com/ja-jp/azure/cloud-adoption-framework/ready/azure-best-practices/resource-abbreviations)
  - ACR のようにハイフンを使えないリソースは、使用可能な文字・長さ・一意性の制約に合わせる。命名を変えたら、ゲートウェイが参照する内部ホスト名などの接続先、テスト、構築資料も新しい名前と照合する。
