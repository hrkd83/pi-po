# pi-po の構築手順

Azure と Microsoft Entra ID が同じテナントにある構成で、1つの Azure Container Apps 環境に pi-po を配備します。第2章で確定するゲートウェイの公開ホストを、Entra の戻り先、スマートフォンの接続先、SCIM の同期先として使います。

| 章 | 作業 | 完了の目安 |
| --- | --- | --- |
| 1 | [配備先とイメージを準備する](01-prerequisites.md) | Container Apps から ACR と PostgreSQL に接続でき、4つのイメージのダイジェストが揃う。 |
| 2 | [公開ゲートウェイを起動する](02-gateway.md) | 既定の HTTPS ホストでゲートウェイのヘルスチェックが応答する。 |
| 3 | [Microsoft Entra ID に Web アプリを登録する](03-entra.md) | 公開ホストの戻り先 URI を登録し、API が使うアプリ ID と資格情報を用意できる。 |
| 4 | [DB を移行し、API・Web・モバイルアプリを配備する](04-deploy.md) | DB 移行が成功し、API と両 Web が応答する。配布するアプリが同じ公開ホストを参照する。 |
| 5 | [SCIM で同期し、初回登録を確認する](05-provisioning.md) | 同期したアカウントがパスキーでログインし、お知らせを開くと管理 Web に既読が反映される。 |

構築の流れは図でも確認できます。[構成資料の「Azureへの配備手順」](../pocket-architecture.html#deploy)
