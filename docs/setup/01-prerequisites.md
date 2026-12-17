# 1. 配備先とイメージを用意する

1. 配備先のサブスクリプションとリソースグループを選び、Azure Container Apps（ACA）環境を用意します。環境から Azure Container Registry（ACR）と PostgreSQL 17 に接続できることを確認します。閉域の既存リソースを使う場合は、すでにそれらへ接続できる環境を選びます。
2. ACR への書き込み権限を用意し、同じリリースの Dockerfile の `gateway`、`registration`、`web`、`api-runtime` を Linux amd64 向けにビルドして格納します。各イメージのリポジトリ名とダイジェストを記録します。
3. イメージ取得用のユーザー割り当てマネージド ID（UAMI）に、ACR の権限モードに合う読み取り権限を付与します。レジストリの ARM audience トークンが有効であることを確認します。コンテナにはこの ID のリソース ID を `registryIdentityId` として渡します。[マネージド ID によるイメージ取得](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity-image-pull)
4. 既存の ACA 環境、ACR、DBに合わせて `frontend.bicep` と `runtime.bicep` の入力を用意します。両モジュールに同じ環境IDとアプリ名の接頭辞を指定します。フロントエンドには ACA 環境の既定ドメインも指定します。[ゲートウェイと両Webの入力](../../infra/bicep/modules/frontend.bicep)・[API・ワーカー・移行ジョブの入力](../../infra/bicep/modules/runtime.bicep)

環境固有の値はリポジトリ直下の `.local/` に記録します。例えば `.local/deployment/state/` に公開FQDN、アプリ・UAMIのID、イメージのダイジェスト、DB移行結果を、`.local/deployment/evidence/` に動作確認結果を保存します。`.local/` はGitとDockerのビルド対象から除外されます。DB資格情報、SCIMトークン、署名鍵はアクセスを制限した保管庫に保存します。

GitHub Actions はビルドと検証を実行します。将来自動配備を追加する場合は、デプロイ専用 ID に GitHub OIDC のフェデレーション資格情報を設定し、対象リポジトリと Azure 側の操作権限を限定します。[GitHub Actions からの Azure ログイン](https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect)

[目次](README.md) · [次の章](02-gateway.md)
