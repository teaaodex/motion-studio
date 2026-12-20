# Motion Studio v1.1 — AI編集仕様

## 保存形式
通常のプロジェクト保存は従来の Schema v2（後方互換）です。「ヘッダー → AI / JSON → 階層型 v3 に変換 → JSONを書き出す」で v3 を保存できます。編集画面と v1.0 の render.py は両形式を読み込みます。旧版は v3 と新規 actions を処理できません。

## Schema v2
- html: 自己完結型HTML文字列。スクリプトは実行しません。
- duration: 秒（1〜120）
- keys: [{t,cam:{x,y,z,rx,ry,rz,p}}]。x,y は論理px、z は倍率、回転は度、p は遠近距離px。
- cam: 現在のカメラ値。キーがないときの出力値。
- bg: 映像背景色。ease: smooth / linear / cinematic。
- tracks: [{selector,start,duration,easing,keyframes}]。CSSセレクター、秒、CSSイージング、Web Animations API形式。offset は0〜1。開始前と終了後も端の値を保持。同一プロパティの競合は後のトラックが優先。
- kind: 任意のトラック分類。transform / appearance は全期間の静的補正。params はUIの入力値（keyframes が実際の描画値）。params を編集する場合は keyframes も同期させること。
- actions: [{selector,type:"type",text,start,duration}]。input / textarea の文字入力演出。文字数に比例して入力し、開始前はdefaultValue、終了後は全文を保持。クリックイベントやページJSの実行は行いません。
- output: {width,height,fps,ss,format}。出力設定の保存。render.py の引数を指定すると上書きできます。
- sourceAnimations: 元CSSのアニメーション調査用メタデータ。直接編集しても描画には反映されません。

## Schema v3
```
{
  "schemaVersion": 3,
  "html": "<html>...</html>",
  "global": {
    "duration": 6,
    "camera": {"keyframes": [], "current": {"x":0,"y":0,"z":1,"rx":0,"ry":0,"rz":0,"p":1000}, "ease":"smooth"},
    "stage": {"background":"#343e60"},
    "output": {"width":3840,"height":2160,"fps":60,"ss":2,"format":"png"}
  },
  "materials": [{
    "id":"material-001", "selector":"#message",
    "animations":[{"order":0,"start":0,"duration":1,"easing":"ease-in-out","keyframes":[{"opacity":0},{"opacity":1}]}],
    "actions":[{"order":0,"type":"type","text":"Hello!","start":1,"duration":2}]
  }]
}
```
materials 内の selector が対象。animations の order は元のトラック順を復元するために使用します（全トラックで指定した場合）。actions は開始時刻と order 順に適用します。素材の静的変形と外観も animations で管理します。

AIへの指示例: 元のHTMLを保持し、global.camera.keyframes と materials のみを編集して、入力欄へ2秒で接近し、文字入力を演出する。完全なJSONを返す。

## v1.0の追加項目

完全なプロジェクトJSONでは、v2とv3ともにルートの studio に作品名 name、HTML表示幅 webW、表示高さ webH、リセット用の initial、仕上げの bright、sat、finish、素材との関連付け refs を保持します。studio.render は書き出し専用で、編集用に開くと解除されます。レンダリングは作品のHTMLに埋め込まれた内容を使います。refs の値だけを変更しても素材は配置されません。

output の width と height は独立した整数です。fps は1〜240で、23.976、29.97、59.94を各1001分母の値として処理します。ss は1〜4の整数です。format は png、ffv1、prores、mp4 です。bg に transparent を指定できます。

演出の off は無効化、group、color、folded はグループの管理用です。分割済みの演出の直下にある full は元の長さ（秒）、offset は元の再生開始位置（秒）です。keyframes 内の offset は0〜1です。

## 部分JSON MotionPatch/1

範囲を選択してJSONをコピーし、AIの結果を同じ範囲の画面へ貼り付けます。作品が変わった場合は再取得してください。単独では render.py に入力できません。

- format、scope、id、revision、selector、from、to は変更しません。
- camera は keys、cam、ease のみを置き換えます。
- material は現在選択しているセレクターの tracks と actions を置き換えます。対象セレクターは変更できません。
- range は IN 以上・OUT 以下の keys と、IN 以上・OUT 未満に開始する tracks と actions を置き換えます。区間をまたぐ演出の再生結果やカメラ補間は区間外に影響する場合があります。
- 各配列は対象範囲の全件を返してください。省略した項目は削除扱いになります。

AIへの指示例

「識別情報と時間範囲を維持し、対象のカメラだけを変更してください。0秒は元の構図、1.5秒で入力欄にズームし、3秒まで保持します。現在の画面サイズを使い、MotionPatch/1 の完全なJSONだけを返してください。」

## v1.1 旧形式の互換性
完全な旧作品JSONの output.screen（desktop / phone / tablet）、output.alpha を studio.webW / webH と bg に変換します。明示された width / height を優先します。正式な部分編集形式は MotionPatch/1 のままです。
旧 MotionStudioPatch/version 1 は、旧DBまたは旧バックアップから移行した作品の元ID、revision、base と現在の作品の編集内容を検証できる場合にのみ受け付けます。元の scope（element は material に対応）と範囲を選び、JSONを貼り付けて差分確認します。旧 range の OUT はすべての開始時刻を含みます。適用後は現行形式を再出力してください。基準版の一致が確認できない場合は新しい部分JSONを出力してください。旧パッチの書き出しは変換済みの完全な作品JSONになります。

## インタラクティブ Beta
完全な作品JSONの studio.interaction は {"version":1,"events":[{"time":0.5,"type":"click","selector":"#settings"}]} の形式です。時刻は作品先頭からの秒で昇順。通常のAI / JSONで検証・適用できます。再現対象は自己完結した自作HTML。記録中は撮影用のサンプル値を使用してください。
