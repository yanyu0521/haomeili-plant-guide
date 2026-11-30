import type { PlantFighter } from './plantFightData';

interface PlantSkillInspiration {
  trait: string;
  basic: string;
  secondary: string;
  special: string;
}

export const plantSkillInspiration = {
  hibiscus: {
    trait: '葉片呈心形，植株耐風，常見於海岸防風林。',
    basic: '心形葉化成近身葉盾，海風吹拂的意象放進收尾重擊。',
    secondary: '把心形葉想像成飛出去又會折返的迴旋鏢。',
    special: '從海岸植株耐風、防風的特性發想，讓角色用風盾承受攻擊。',
  },
  casuarina: {
    trait: '細長小枝有明顯的節，果序木質化成小毬果。沿海林帶可減弱飛砂。',
    basic: '把枝節和硬質小毬果化為快拳和重擊的造型。',
    secondary: '把硬質小毬果變成向前發射的彈丸。',
    special: '把防風林邊的海風與飛砂轉化為向前突進的動作。',
  },
  lumnitzera: {
    trait: '生長於潮間帶。部分植株的屈膝狀呼吸根會露出泥面，協助氣體交換。',
    basic: '以潮泥和貼近泥面的根部為三段低身動作的素材。',
    secondary: '把露出泥面的屈膝根想像成沿地面橫掃的弧線。',
    special: '把潮間帶根系轉化為暫時束縛地面對手的招式。',
  },
  pittosporum: {
    trait: '枝端常聚生革質葉，成熟蒴果裂開後露出紅色種子。',
    basic: '以枝端的枝葉輪廓發展出點刺、橫擊和重刺。',
    secondary: '把海桐的木質枝條化成前伸的短矛。',
    special: '取材自裂果中鮮紅的種子，讓角色將它們分次射出。',
  },
  pongamia: {
    trait: '有羽狀複葉與扁平木質莢果。莢果可浮在水面，隨水流散布。',
    basic: '展開的羽狀複葉用於掃擊，扁莢則化為重拳和下落一擊。',
    secondary: '以扁平莢果的形狀設計成弧線投擲物。',
    special: '把果莢隨水漂移的特性改編成落地後仍會向前滑行的攻擊。',
  },
  dactyloctenium: {
    trait: '草葉狹長，數枚指狀穗從莖頂向外展開，形狀像爪。',
    basic: '用草葉的細長輪廓做低掃，以爪形穗作為末段刺擊。',
    secondary: '把放射狀的爪形穗轉化成向地面落下的一斬。',
    special: '以爪形穗和海岸砂地發想出貼地前進的砂旋。',
  },
  crinum: {
    trait: '葉片長而呈帶狀。粗花莖頂端開出具淡香的白花，花瓣細長。',
    basic: '用長葉、挺立花莖和成叢葉片演繹劈、刺與旋掃。',
    secondary: '讓細長帶狀葉在招式中像長鞭一樣劃過。',
    special: '把花香向外散開的想像與細長花瓣結合成近身風環。',
  },
  'casuarina-long-branch': {
    trait: '參考地圖記錄的是細長下垂的小枝，只辨識至木麻黃屬。',
    basic: '用小枝的長度、枝節與下垂方向設計抽擊、點刺和回掃。',
    secondary: '把下垂細枝的曲線延伸成可以揮動的長鞭。',
    special: '把細枝在風中擺動的形象放大成蓄力風鞭。',
  },
  leucaena: {
    trait: '細小葉片排成二回羽狀複葉，白色小花聚成球形，結扁平長莢。在臺灣屬外來入侵植物。',
    basic: '三段分別取材自羽狀葉、球形花序與細長莢果。',
    secondary: '將成列的羽片轉為分拍刺出的攻擊節奏。',
    special: '把銀合歡快速擴張、競爭空間的特性化為短暫束縛。',
  },
  rhizophora: {
    trait: '向下延伸的支柱根有如拱架，可穩固泥灘。胎生苗在母株上萌發並伸長。',
    basic: '根部用於推與重擊，細長胎生苗則成為刺擊的造型。',
    secondary: '把向外伸展的支柱根設計成從側面橫掃。',
    special: '把立於泥地的拱形根架放大為攔截飛行物的屏障。',
  },
  heliotropium: {
    trait: '葉片與花序覆有銀白色細毛，小白花排列成蠍尾狀花序。',
    basic: '銀白葉片、彎曲花序及聚在枝端的葉叢各對應一段普攻。',
    secondary: '以銀白絨毛的色澤設計短程風刃。',
    special: '把銀白外觀想像成鏡面，演繹為能反彈飛行物的招式。',
  },
  avicennia: {
    trait: '泥面常有成群、鉛筆般直立的呼吸根，協助根系換氣。',
    basic: '以灰綠葉片、單根和成群呼吸根依序呈現三段攻擊。',
    secondary: '把細直的呼吸根轉為單點突刺，減速是遊戲效果。',
    special: '把成片直立的呼吸根變成分批出現的地面根陣。',
  },
  terminalia: {
    trait: '水平側枝形成一層層傘狀樹冠。葉片落下前可轉色，果皮富含纖維。',
    basic: '層枝、落葉及纖維果各用於一段普攻。',
    secondary: '以纖維質果實為原型，設計成沿高弧線拋出的投擲物。',
    special: '把傘狀樹冠與成片落葉結合成能掃開飛行物的旋風。',
  },
  thespesia: {
    trait: '葉尖延長，杯形花萼邊緣平截，花瓣初開呈黃，之後逐漸轉紅。',
    basic: '葉尖、黃花與轉紅後的花瓣依序成為三段招式的造型。',
    secondary: '用花色變化設計紅黃花瓣的扇形連擊。',
    special: '把花瓣變色變成蓄力提示，轉紅後以花瓣爆開收尾。',
  },
  melaleuca: {
    trait: '灰白樹皮能一層層剝落，白花密集排列成瓶刷狀花序。',
    basic: '瓶刷狀花穗用於點刺，層狀樹皮和枝葉用於護拳及回擊。',
    secondary: '以密集花序發想出一團可短暫封路的花粉特效。',
    special: '把能逐層剝落的樹皮轉化成受擊時逐層消耗的護甲。',
  },
} satisfies Record<PlantFighter['id'], PlantSkillInspiration>;
