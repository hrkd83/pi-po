# 5. SCIM で同期し、初回登録を確認する

第4章で DB 移行と API の配備を完了し、API に専用の `SCIM_TOKEN` と対象の `ENTRA_TENANT_ID` を設定しておきます。Entra で対象アプリのプロビジョニングとアカウント割り当てを設定できる権限を確認します。以下の `<host>` は、第2章で HTTPS 疎通を確認したゲートウェイの公開ホスト名です。

## Entra から pi-po にユーザーを同期する

1. Microsoft Entra 管理センターの「エンタープライズ アプリケーション」で、カスタム SCIM プロビジョニングに対応したアプリを開きます。必要に応じて非ギャラリーアプリを作成し、第3章の Web アプリと同じ検証用アカウントを割り当てます。
2. 「プロビジョニング」で、テナント URL に `https://<host>/scim/v2`、シークレットトークンに API と同じ専用 Bearer トークンを指定し、「接続のテスト」を実行します。[Microsoft の SCIM 設定](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups)
3. 同期範囲を割り当てたユーザーとグループに限定します。pi-po ではユーザーの台帳を管理するため、`Users` の同期を有効、`Groups` の同期を無効にします。グループはユーザーの割り当て範囲を指定するために使えます。
4. 属性マッピングを設定します。

   | Entra の属性 | pi-po の SCIM 属性と用途 |
   | --- | --- |
   | `objectId` | `externalId`。照合属性に指定します。初回登録で ID トークンの `oid` と照合する値です。 |
   | `userPrincipalName` | `userName` |
   | `displayName` | `displayName` |
   | `mail` | `emails[type eq "work"].value`。メールが未設定なら、メール形式の `userName` を使います。 |
   | アカウントの状態・割り当て解除 | `active`。利用停止・割り当て解除で `false` が届くことを確認します。 |
   | `department`、`jobTitle`（任意） | `urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department`、`title` |

5. 「オンデマンドでプロビジョニング」で登録を試すアカウントを先行同期します。対象ユーザーのオブジェクト ID と台帳の `externalId` の一致、`active=true` を確認してから、同じ対象範囲で定期同期を開始します。

## パスキー登録からお知らせの既読まで確認する

1. 同期したアカウントで PC の `https://<host>/setup/` を開き、Entra でサインインします。API は ID トークンの `tid`・`oid` を台帳と照合します。登録用 QR が表示されることを確認します。
2. スマートフォンの pi-po で QR を読み、端末にパスキーを作成します。PC と端末の6桁のコードが一致することを確認して PC で登録を承認し、pi-po のパスキーで再ログインします。
3. 発信権限のあるアカウントで `https://<host>/admin/` からお知らせを公開します。一般ユーザーが携帯回線からアプリで閲覧し、管理 Web に既読が反映されることを確認します。Push を使う場合はワーカーに APNs 鍵を設定し、配信した通知を実機で開いて遷移を確認します。
4. 割り当て対象外のアカウントで初回登録が拒否されることを確認します。失効と再登録には専用のテストアカウントを使い、無効化の同期後に旧鍵や既存セッションで利用できないことを確認します。[受け入れシナリオ](../prototype-acceptance.md)

この配備構成での自動 SCIM 同期から実機での初回登録までの通し検証は未実施です。

## SCIM にフェデレーションを使う場合

SCIM では Entra が pi-po の API に接続します。現行 API は専用 Bearer トークンを検証します。Entra のプロビジョニングで Workload Identity Federation を使うには、pi-po にプロビジョニング用のトークン交換エンドポイントと短命 SCIM トークンの発行・検証を追加する必要があります。

トークン交換時に、Entra から受信する JWT の署名、Issuer、Subject、Audience、有効期限、プロビジョニングクライアントのアプリ ID（`azp`）を検証します。Entra には接続ごとの Client Identifier、Token Endpoint、SCIM URL を設定して疎通を確認します。[Microsoft の SCIM フェデレーション設定](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups#workload-identity-federation)

[前の章](04-deploy.md) · [目次](README.md)
