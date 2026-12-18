# pi-po の構築手順

最初に Azure パブリック DNS ゾーンを用意し、公開ホスト名を決めます。その後、Azure と Microsoft Entra ID が同一テナントにある構成で、`phase` を切り替えて `azd up` で Container Apps に配備します。公開ホストは Entra の戻り先、スマートフォンの接続先、SCIM の同期先に共通です。

| 章 | 作業 | 完了の目安 |
| --- | --- | --- |
| 0 | [Azure パブリック DNS と公開ホスト名を用意する](00-public-dns.md) | 外部 DNS で引いたゾーンの NS が Azure の割当値と一致し、dev 用の公開ホスト名が決まっている。 |
| 1 | [azd の環境・入力・サイズとイメージを準備する](01-prerequisites.md) | 新規構築では製品名・環境名から決まるサービス用 RG に基盤ができ、Container Apps から ACR と PostgreSQL に接続できる。 |
| 2 | [ゲートウェイを起動し、独自ドメインで公開する](02-gateway.md) | CNAME・TXT と TLS 証明書を設定し、第0章で選んだホスト名で HTTPS のヘルスチェックが応答する。 |
| 3 | [Microsoft Entra ID に Web アプリを登録する](03-entra.md) | 公開ホストの戻り先 URI を登録し、API が使うアプリ ID と資格情報を用意できる。 |
| 4 | [DB を移行し、API・Web・モバイルアプリを配備する](04-deploy.md) | DB 移行が成功し、API と両 Web が応答する。配布するアプリが同じ公開ホストを参照する。 |
| 5 | [SCIM で同期し、初回登録を確認する](05-provisioning.md) | 同期したアカウントがパスキーでログインし、お知らせを開くと管理 Web に既読が反映される。 |

構築の流れは図でも確認できます。[構成資料の「Azureへの配備手順」](../pocket-architecture.html#deploy)
