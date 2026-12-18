# 3. Microsoft Entra ID に Web アプリを登録する

pi-po は、初回のパスキー登録で OpenID Connect（OIDC）による本人確認を行います。Azure Container Apps と同じテナントで、アプリ登録、資格情報の管理、エンタープライズアプリケーションへの割り当てに必要な権限を確認します。以下の `<host>` には、第2章で確認したゲートウェイの公開ホスト名を指定します。

## Web アプリと戻り先を設定する

1. Microsoft Entra 管理センターの「アプリの登録」→「新規登録」を開きます。アカウントの種類は「この組織ディレクトリのみに含まれるアカウント」、プラットフォームは「Web」を選びます。リダイレクト URI は `https://<host>/api/entra/callback` です。初回登録画面の `https://<host>/setup/` からサインインすると、API がこの URI で認可応答を受け取ります。
2. 「認証」で保存した URI を確認します。pi-po は認可コードフローと PKCE（S256）を使います。暗黙的フローとパブリッククライアントフローは無効にします。「API のアクセス許可」で、本人確認に使う委任スコープ `openid` と `profile` を確認します。同意はテナントのポリシーに従って設定します。[Microsoft の OIDC 設定](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/add-application-portal-setup-oidc-sso)
3. 「概要」のディレクトリ（テナント）ID とアプリケーション（クライアント）ID を記録します。第4章で API に設定する `ENTRA_TENANT_ID` と `ENTRA_CLIENT_ID` に使います。
4. 「エンタープライズ アプリケーション」で対応するアプリを開きます。利用を割り当てたアカウントに限定するには、「プロパティ」の「割り当てが必要ですか？」を「はい」にし、「ユーザーとグループ」で対象を割り当てます。初回 SSO に適用される条件付きアクセスと MFA を確認します。pi-po の発信権限を付ける場合は、そのユーザーのオブジェクト ID を API の `ENTRA_ADMIN_OBJECT_IDS` に指定します。[ユーザーまたはグループの割り当て](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/assign-user-or-group-access-portal)

## API のクライアント認証を設定する

API が認可コードを交換する際の認証方式を次の3つから1つ選びます。複数を同時に設定することはできません。テナント ID やアプリ ID などの環境固有の値は `.local/` に記録し、秘密鍵やシークレットの値はアクセスを制限した保管庫に保存します。

| 方式 | Entra のアプリ登録 | 第4章で使用する設定 |
| --- | --- | --- |
| フェデレーション資格情報（FIC） | Web アプリに API 専用のマネージド ID を信頼する FIC を登録 | v2 の `apps` で `apiOidcIdentityId` と `apiOidcClientId` を指定。API には `ENTRA_MANAGED_IDENTITY_CLIENT_ID` が渡る |
| 証明書 | 「証明書とシークレット」→「証明書」に公開証明書を登録 | 対応する RSA 秘密鍵と証明書をまとめた PEM を Bicep の保護パラメーター `entraClientPem` に指定。API には `ENTRA_CLIENT_PEM_FILE` でマウント先のパスが渡る |
| クライアントシークレット | 「証明書とシークレット」でクライアントシークレットを作成 | シークレットの値を保護パラメーター `entraClientSecret` に指定。API には `ENTRA_CLIENT_SECRET` として渡る |

Azure では証明書方式での本人確認と登録用 QR の発行を確認済みです。FIC での初回サインインから QR 発行までの通し試験は未実施です。[API の実装](../../apps/api/src/pocket/modules/identity/auth.py)・[Microsoft の証明書資格情報](https://learn.microsoft.com/en-us/entra/identity-platform/certificate-credentials)

### フェデレーション資格情報を使う場合

v2 の `foundation` は API 専用のユーザー割り当てマネージド ID（UAMI）を作成します。[既存の v2 基盤への単独配備](../../infra/README.md)も可能です。Azure パブリッククラウドでの設定手順は次のとおりです。

1. `foundation` の配備出力を確認し、以下の対応で設定します。既存の基盤で専用 ID を単独配備した場合は、中央列の出力を使います。

   | `foundation` の出力 | 単独配備の出力 | 設定先と用途 |
   | --- | --- | --- |
   | `PIPO_API_OIDC_IDENTITY_ID` | `resourceId` | `params.local.json` の `apiOidcIdentityId`。API の Container App に割り当てる UAMI の Azure リソース ID |
   | `PIPO_API_OIDC_CLIENT_ID` | `clientId` | `params.local.json` の `apiOidcClientId`。API がトークン取得時に選択する UAMI のクライアント ID |
   | `PIPO_API_OIDC_PRINCIPAL_ID` | `principalId` | Entra に登録する FIC の Subject |

   `entraClientId` には Web アプリのアプリケーション（クライアント）ID を指定します。`entraClientId` と `apiOidcClientId` に同じ ID を指定すると起動時の検証に失敗します。ACR のイメージ取得には従来どおり `registryIdentityId` の UAMI を使います。

2. Entra の「アプリの登録」から上記の Web アプリを開き、「証明書とシークレット」→「フェデレーション資格情報」で「マネージド ID」を選びます。API 専用 UAMI を選択して保存し、以下の値を確認します。UAMI を再作成した場合は3つの値を再確認し、FIC と配備設定を更新してください。[マネージド ID を信頼するアプリ登録](https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation-config-app-trust-managed-identity)

   | 設定 | 照合する値 |
   | --- | --- |
   | Issuer | `https://login.microsoftonline.com/<tenant-id>/v2.0` |
   | Subject | API 専用 UAMI のプリンシパル ID（`principalId`） |
   | Audience | `api://AzureADTokenExchange` |

   管理チームに設定を依頼する場合は、対象のテナント、サブスクリプション、RG、UAMI 名と上記の3項目を共有します。「その他の発行者」を選ぶ場合は「明示的なサブジェクト識別子」を指定し、このアプリ内で一意の FIC 名を付けます。

3. [第4章](04-deploy.md)で API を配備し、[第5章](05-provisioning.md)で対象アカウントを同期した後、初回登録画面でサインインして QR が表示されることを確認します。

API は `ENTRA_MANAGED_IDENTITY_CLIENT_ID` で指定した UAMI を使って `api://AzureADTokenExchange/.default` 向けの短命トークンを取得します。認可コードと PKCE の `code_verifier` を Entra に送る際、このトークンを `client_assertion` に、Web アプリの `ENTRA_CLIENT_ID` を `client_id` に指定します。[Microsoft の認可コードフロー](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow)

[前の章](02-gateway.md) · [目次](README.md) · [次の章](04-deploy.md)
