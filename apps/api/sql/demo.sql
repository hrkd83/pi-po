-- Local demo fixtures. Loaded only when DEMO_MODE=true.

insert into users (id, name, email, role, department, job_title)
      values ('aoi', '青井 ひなた', 'aoi@example.test', 'employee', '営業部', '営業担当'),
             ('ren', '蓮見 まこと', 'ren@example.test', 'employee', '開発部', 'エンジニア'),
             ('admin', 'IT部門', 'admin@example.test', 'admin', 'IT部門', 'IT運用担当')
      on conflict (id) do update set name = excluded.name, department = excluded.department, job_title = excluded.job_title
      where users.id = 'admin' and users.email = 'admin@example.test' and users.name = '総務担当'
        and users.department = '総務部' and users.job_title = '緊急連絡担当';

insert into emergency_alerts
      (id, title, body, author_id, created_at, kind, status, impact, workaround, next_update_at, updated_at)
      values ('00000000-0000-4000-8000-000000000001', '社内VPNに接続しづらい状況です',
        '一部の利用者から、社外からのVPN接続が途中で止まると報告がありました。IT部門で原因を調査しています。',
        'admin', clock_timestamp() - interval '50 minutes', 'incident', 'identified',
        '社外からVPN経由で使う社内ファイル共有と勤怠システムに影響があります。',
        'VPNが不要な業務を先に進めてください。利用できるクラウドサービスは通常どおり使えます。',
        date_trunc('minute', clock_timestamp() + interval '30 minutes'), clock_timestamp() - interval '12 minutes')
      on conflict (id) do update set title = excluded.title, body = excluded.body, choices = excluded.choices,
        created_at = excluded.created_at, kind = excluded.kind, status = excluded.status, impact = excluded.impact,
        workaround = excluded.workaround, next_update_at = excluded.next_update_at, updated_at = excluded.updated_at
      where emergency_alerts.author_id = 'admin' and emergency_alerts.title = '【訓練】安全確認にご協力ください'
        and emergency_alerts.body = 'これはPocketの動作を確認するための訓練です。現在の状況を回答してください。実際の災害通知ではありません。';

insert into emergency_alerts (id, title, body, author_id, created_at, kind, status)
      values ('00000000-0000-4000-8000-000000000003', 'ITヘルプの検索ページを公開しました',
        'パスワードの変更、端末のセットアップ、アプリの申請手順をまとめて検索できます。社内ポータルの「ITヘルプ」から開けます。',
        'admin', clock_timestamp() - interval '3 hours', 'feature', null),
      ('00000000-0000-4000-8000-000000000004', '社内Wi-Fiの接続障害',
        '本社の一部フロアでWi-Fiに接続できない時間帯がありました。現在は通常どおり利用できます。',
        'admin', clock_timestamp() - interval '1 day', 'incident', 'resolved'),
      ('00000000-0000-4000-8000-000000000005', '勤怠システムの定期メンテナンス',
        '次回の定期メンテナンス中は勤怠システムを一時停止します。停止時間は社内ポータルの運用予定でご確認ください。',
        'admin', clock_timestamp() - interval '5 hours', 'update', null)
      on conflict (id) do nothing;

insert into incident_updates (alert_id, author_id, body, status, next_update_at, created_at)
      select a.id, a.author_id, case a.id
        when '00000000-0000-4000-8000-000000000001' then '接続障害の原因をVPNゲートウェイの設定に絞り込みました。設定の切り戻しを進めています。'
        else '機器を交換し、対象フロアで接続できることを確認しました。'
      end, a.status, a.next_update_at, coalesce(a.updated_at, a.created_at + interval '30 minutes')
      from emergency_alerts a where a.id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004')
        and a.kind = 'incident' and not exists (select 1 from incident_updates entry where entry.alert_id = a.id);

insert into alert_recipients (alert_id, user_id)
      select a.id, u.id from emergency_alerts a cross join users u
      where a.id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000005')
        and u.id in ('aoi', 'ren', 'admin')
      on conflict do nothing;

insert into chat_groups (id, name, created_by, created_at)
      values ('00000000-0000-4000-8000-000000000002', 'pi-po おためし連絡', 'aoi', clock_timestamp() - interval '2 hours')
      on conflict (id) do update set name = excluded.name
      where chat_groups.created_by = excluded.created_by and chat_groups.name = 'Pocket おためし連絡';

insert into chat_members (group_id, user_id, role, joined_at)
      select '00000000-0000-4000-8000-000000000002'::uuid, id,
             case when id = 'aoi' then 'admin' else 'member' end, clock_timestamp() - interval '2 hours'
      from users where id in ('aoi', 'ren', 'admin') on conflict do nothing;

insert into chat_messages (group_id, author_id, body, client_message_id, created_at)
      values ('00000000-0000-4000-8000-000000000002', 'aoi',
      'ここはテスト用のグループです。会社のメールや個人の電話番号を使わずに連絡できます。',
      'demo-welcome', clock_timestamp() - interval '30 minutes') on conflict do nothing;
