# 機微情報チェックと監査済みコミット

リポジトリ直下で `node scripts/check-public-data.mjs install` を実行すると、そのクローンの `core.hooksPath` に `.githooks` を設定します。既存の独自フックがある場合は、対応するリポジトリのフックをそこから呼び出してください。push 前のテストに使う依存関係は、クローンごとに準備します。[ローカルテストの手順](local-tests.md)

| タイミング | 検査内容 |
| --- | --- |
| コミット前 | Gitのインデックスから、コミットに含まれるファイル名・種類・内容を読み取ります。部分的にステージした場合も、実際にコミットする内容を検査します。 |
| メッセージ確定時 | コミットメッセージ、作成者・コミット実行者、ブランチ名を検査します。 |
| push 前 | `HEAD`、ローカルブランチ、リモート追跡ブランチ、タグに送信対象を加え、検査済み基準点がカバーしていない履歴を検査します。送信する参照名・タグ・先端ツリー、途中で追加して後から削除したファイルも対象です。検査に合格し、送信する更新がある場合は `pnpm verify` を実行します。検査やテストが失敗すると push を中断します。 |
| PR の作成・更新時 | GitHub Actions の `Public data check` が検査プログラムをテストし、仮のマージ結果のツリーと PR に含まれるコミットを調べます。 |
| push 後 | `Public data check` が今回の push に含まれるコミットと送信先のツリーを検査します。PR をマージしたときは、実際に `main` に入ったツリーも検査します。 |
| 監査タグの発行時 | 発行者がローカルで公式 `main` の履歴検査を実行し、合格したコミットに注釈付きタグを付けて公開します。 |

公式リポジトリの `main` では PR が必須です。最新の `main` を取り込んだ状態で `Public data check` に合格することが、唯一の必須ステータスチェックです。push 前の `pnpm verify` は Git フックを有効にした環境で動きます。Docker Compose のビルドやスモークテストを GitHub で行うには、Actions 画面から `pi-po CI` を手動で実行します。[機微情報チェック](../.github/workflows/public-data.yml)・[手動 CI](../.github/workflows/ci.yml)

`.local/`、`.pocket-local/`、実際の `.env`、署名鍵などは強制追加してもパスで拒否します。公開する環境変数の記入例は値も検査します。本文では代表的な秘密鍵・トークン、接続資格情報、Azureの識別子・環境ホスト、メールアドレスなどを検査します。既存の公開ロゴ・アイコンはパスとハッシュを照合します。新しいバイナリーや4 MiBを超えるファイルは確認が必要です。[検出規則](../scripts/public-data-rules.mjs)・[GitとCIの検査プログラム](../scripts/check-public-data.mjs)

組織固有の名称や独自ドメインも検出するには、アクセスを制限したローカルファイルに1行1語で記入し、そのパスを環境変数 `PIPO_PRIVATE_TERMS_FILE` で指定します。辞書には `.local/` またはチェックアウト外の保管先を使います。この辞書はGitHubへ送信しません。

Gitが端末名から生成したメールアドレスや個人・会社のメールアドレスを検出した場合は、このクローンの `user.email` に自分のGitHubのnoreplyアドレスを設定します。

コミット前に `node scripts/check-public-data.mjs staged` でインデックスを再検査できます。検出時は規則名と検査内の位置・行番号を表示し、本文・値・ファイル名はログに出しません。ステージ内容の確認には `git diff --cached`、履歴の確認には `git log` をローカルで使います。端末での差分確認では、文意から分かる機密事項や画像の表示内容も確認してください。

## 監査済みの範囲を確認する

公式リポジトリで公開するタグの形式は `public-data-checkpoint-<FULL_COMMIT_SHA>-<RULES_SHA256>` です。前半は検査済みの `main` のコミット、後半は公開検査規則の版を示します。そのコミットから親をたどって到達できる履歴全体が、その版で検査を終えた範囲です。別のブランチから取り込んだ履歴は、マージ後のコミットに基準点を発行すると、そのタグの対象に含まれます。

公式タグを取得して、現在のブランチの履歴に含まれる基準点を表示できます。

```sh
git fetch --no-tags https://github.com/hrkd83/pi-po 'refs/tags/public-data-checkpoint-*:refs/tags/public-data-checkpoint-*'
git tag --list --merged HEAD 'public-data-checkpoint-*'
```

pre-push は、現在の規則に合う手元の注釈付きタグを公式リポジトリに照会し、タグのオブジェクト ID が一致した基準点を使います。初回、規則変更後、公式タグを確認できない場合、または `PIPO_PRIVATE_TERMS_FILE` で辞書を指定した場合は、対象の全履歴を検査します。基準点を使わずに手元の全履歴を検査するには `node scripts/check-public-data.mjs all-history` を実行します。起点は `HEAD`、ローカルブランチ、リモート追跡ブランチ、タグです。

## 公式リポジトリで監査タグを保護する

初回の発行前に、GitHub の **Settings → Rules → Rulesets → New tag ruleset** で次の2つのルールセットを作ります。どちらも対象のタグ名を `public-data-checkpoint-*`、適用状態を `Active` にします。

| 用途 | ルール | Bypass list |
| --- | --- | --- |
| 発行権限を限定する | `Restrict creations` | 発行権限を与えるチーム、ロール、または GitHub App |
| 発行済みタグを固定する | `Restrict updates` と `Restrict deletions` | 空欄 |

公式に既存の基準点がある場合は、使い始める前に各タグの発行元と検査記録を確認します。[GitHub のルールセット設定](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)

## マージ後に監査タグを発行する

1. PR の検査結果を確認してマージします。ローカルの `main` を同期し、`git rev-parse HEAD` で監査対象のコミット SHA を確認します。複数の PR をまとめて検査する場合も、その時点の `main` を対象にします。

   ```sh
   git switch main
   git pull --ff-only https://github.com/hrkd83/pi-po main
   git rev-parse HEAD
   ```

2. 公式リポジトリの Actions で、その SHA の `main` への push に対して `Public data check` が成功したことを確認します。発行権限を持つアカウントで、タグに使う Git の名前とメールアドレスが公開用であることを確認し、次を実行します。発行コマンドは公式 `main` との一致と履歴検査の合格を確認し、タグをローカルに作成します。

   ```sh
   node scripts/check-public-data.mjs issue-checkpoint
   ```

3. 表示されたタグ名を指定して公式リポジトリへ push します。注釈には対象リポジトリ・参照・規則の版を記録します。非公開辞書とその内容はローカルに保管します。

   ```powershell
   $tag = '<表示されたタグ名>'
   git push https://github.com/hrkd83/pi-po "refs/tags/$tag"
   ```
