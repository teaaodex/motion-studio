# Motion Studio v0.8 — AI編集仕様

## 保存形式
通常のプロジェクト保存は従来の Schema v2（後方互換）です。「ヘッダー → AI / JSON → 階層型 v3 に変換 → JSONを書き出す」で v3 を保存できます。編集画面と v0.8 の render.py は両形式を読み込みます。旧版は v3 と新規 actions を処理できません。

## Schema v2
- html: 自己完結型HTML文字列。スクリプトは実行しません。
- duration: 秒（1〜120）
- keys: [{t,cam:{x,y,z,rx,ry,rz,p}}]。x,y は論理px、z は倍率、回転は度、p は遠近距離px。
- cam: 現在のカメラ値。キーがないときの出力値。
- bg: 映像背景色。ease: smooth / linear / cinematic。
- tracks: [{selector,start,duration,easing,keyframes}]。CSSセレクター、秒、CSSイージング、Web Animations API形式。offset は0〜1。開始前と終了後も端の値を保持。同一プロパティの競合は後のトラックが優先。
- kind: 任意のトラック分類。transform / appearance は全期間の静的補正。params はUIの入力値（keyframes が実際の描画値）。params を編集する場合は keyframes も同期させること。
- actions: [{selector,type:"type",text,start,duration}]。input / textarea の文字入力演出。文字数に比例して入力し、開始前はdefaultValue、終了後は全文を保持。クリックイベントやページJSの実行は行いません。
- output: {width,height,fps,ss,format}。出力設定の保存。実際のレンダリング設定は render.py の引数で指定。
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

## v0.12.0 の追加項目
output は width、height（実出力寸法）、size（長辺の基準値）、ratio（16:9、9:16、1:1、4:3、3:4、3:2、2:3、21:9、2.39:1、custom）、screen（desktop、phone、tablet）、alpha、fps、ss、format を保持します。custom のときは customWidth と customHeight も実寸法と一致させます。FPSの23.976、29.97、59.94はそれぞれ24000/1001、30000/1001、60000/1001として計算します。

## 部分JSON
format が MotionStudioPatch の場合は data の中だけを編集してください。version、project、revision、base、type、selector、lo、hi は固定です。未指定のフィールドを補わず、オブジェクト全体を返してください。
- camera は data.keys、data.cam、data.ease を置換します。
- element は selector に一致する data.tracks と data.actions のみを置換します。対象のHTMLと他要素は変更しません。
- range は開始時刻が lo 以上 hi 以下のカメラキー、素材トラック、入力操作を置換します。単位は作品の先頭からの秒です。区間外から続く演出は対象外です。演出の終端が範囲外に続く場合があります。
- 配列から省いた項目は削除されます。キー時刻の重複を避けてください。差分確認を経て適用したら、レンダリング用に完全なプロジェクトJSONを再保存します。
