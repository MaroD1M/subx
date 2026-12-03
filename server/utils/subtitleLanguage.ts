import { open, stat } from 'fs/promises'
import * as chardet from 'chardet'
import iconv from 'iconv-lite'

const SAMPLE_CHUNK_BYTES = 64 * 1024
const CJK_PATTERN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g
const LATIN_PATTERN = /[A-Za-z]/g

// 高频简繁特征字，用于轻量判断字幕脚本，不追求完整字表。
const SIMPLIFIED_ONLY = new Set(Array.from('这们应对时国说见让认识语书车门东长开关吗么儿头还进过发样现点爱听写读学习觉脑电话视边变处从众优会为与无个务动势区医华单卖卫参双台叶号后员启响哑唤团园围图圆坏块坚坛垒墙壮声壳壶备复够夹夺奋奖妆妇妈娱娄婴宁宝实宠审宪宫宽宾寻导寿将尔尘尝尧层屉届属岁岂岗岚岛岭峡峦崭巩币帅师帐帘帜带帮广庄庆庐库庙废异弃张弹归当录彦彻径忆忏忧怀态怜总恋恳恶恼悦悬惊惧惨惩惫惭惯愤愿懒戏户扑执扩扫扬扰抚抛抢护报担拟拢拣拥拨择挂挚挛挟挠挡挣挤挥捞损捡换捣据掳掷掸揽搀搁搂搅携摄摆摇摊撑撵撸攒敌敛数斋斓旷昙显晋晒晓晕晖暂术机杀杂权条来杨极构枪柜柠标栈栋栏树档桥桦桨桩梦检楼榄榈榉槛横欢欧歼殇残殒殓殚殡毁毕毙气氢氩汇汉汤沟没沣沤沥沦沧沪泞泪泶泷泸泻泼泽泾洁洒洼浃浅浆浇浈浊测济浏浑浒浓浔涂涌涛涝涞涟涡涣涤润涧涨涩淀渊渍渎渐渑渔渗温游湾湿溃溅满滤滥滨滩潜澜灭灯灵灾灿炉炖炜点炼炽烁烂烛烟烦烧烨烩烫烬热焕爱爷牍牵牺犊状犹狈独狭狮狰狱猎猪猫献獭玑玛玮环现玺珐珑琐琼瑶电画畅畴疗疟疮疯痒痪痫瘅瘘瘪瘫瘾癞癣癫皑皱盏盐监盖盗盘眍眦睁睐睑瞒瞩矫矶矾矿码砖砚砺础硕确碍礼祢祯祷祸禀禄禅离秃秆种积称秽税稣稳穷窃窍窑窜窝窥竖竞笃笋笔笺笼筑筛筝筹签简箦箧箩箪箫篑篓篮篱籁类籼粤粪粮紧纠纡红纣纤约级纪纫纬纯纰纱纲纳纵纶纷纸纹纺纽线练组绅细织终绊绍绎经绑绒结绕绘给绚绛络绝绞统绢绣绥继绩绪绫续绮绯绰绳维绵绶绷绸综绽绿缀缂缃缄缅缆缇缈缉缎缓缔缕编缘缚缝缠缤缨缩缪缭缮罂网罗罚罢羁羡翘耸耻聂聋职联聪肃肠肤肾肿胀胁胆胜胧胨胪胫胶脉脏脐脑脓脚脱脸腊腌腻腾舆舰舱艰艳艺节芜芦苇苍苏苹茎茧荆荐荚荛荞荟荡荣荤荧荨荩荪荫药莱莲莳获莹莺萝萤营萦萧萨葱蒋蓝蓟蓠蓣蓦蔷蔹蔺蔼蕴藓虏虑虚虫虬虽虾蚀蚁蚂蚕蚝蚬蛊蛎蛏蛮蛰蛱蛲蛳蛴蜕蜗蜡蝇蝈蝉蝎蝼衅衔补衬袄袅袜袭装裆裢裣裤裥褛褴见观规觅视览觉觊觎觐觑触誉誊计订讣认讥讦讧讨让讪讫训议讯记讲讳讴讵讶讷许讹论讼讽设访诀证诂诃评诅识诈诉诊诋诌词诏译诒诓诔试诗诘诙诚诛话诞诟诠诡询诣诤该详诧诨诩诫诬语误诰诱诲说诵请诸诺读诽课诿谁调谄谅谆谈谊谋谍谎谏谐谑谒谓谕谗谙谚谛谜谟谢谣谤谦谧谨谩谪谬谭谱谴谷贝贞负贡财责贤败账货质贩贪贫贬购贮贯贰贱贴贵贷贸费贺贻贼贾贿赁赂赃资赅赈赉赊赋赌赎赏赐赔赖赘赚赛赞赠赡赢赵赶趋跃跄践跷跸跻踊踌踪踬踯蹑蹒蹰蹿躁躏躯车轧轨轩转轭轮软轰轴轶轸轻轼载轿辅辆辈辉辊辍辐辑输辕辖辗辘辙辚辞辩辫边辽达迁过迈运还这进远违连迟迩迹适选逊递逻遗遥邓邝邬邮邹邺邻郁郏郐郑郓郦郧郸酝酱酿释鉴钅钆钇针钉钊钋钌钍钎钏钐钒钓钔钕钗钙钚钛钝钞钟钠钡钢钣钤钥钦钧钨钩钪钫钬钮钯钱钲钳钴钵钹钻钼钽钾钿铀铁铂铃铅铆铈铉铊铋铌铍铎铐铑铒铓铕铖铗铙铛铜铝铞铟铠铡铢铣铤铥铧铨铩铪铫铬铭铮铯铰铱铲铳铵银铷铸铺铼铽链铿销锁锂锃锄锅锆锇锈锉锊锋锌锐锑锒锓锔锕锖锗错锚锛锜锝锞锟锡锢锣锤锥锦锨锩锪锫锬锭键锯锰锱锲锴锵锶锷锸锹锻镀镁镂镄镅镇镉镊镌镍镎镏镐镑镒镓镔镕镖镗镘镙镜镝镞镟镠镡镢镣镤镥镦镧镨镩镪镫镬镭镯镰镱镲镳镶长门闩闪闭问闯闰闲间闵闷闸闹闺闻闼闽闾阀阁阂阅阆阇阈阉阊阋阌阍阎阏阐阑阔阕阖阗阙队阳阴阵阶际陆陇陈陉陕陨险随隐隶难雏雳雾霁霉霭靓静靥韦韧韩韪韫韬韵页顶项顺须顽顾顿颁颂预颅领颇颈颊颌颍颐频颓颔颖颗题颚颛颜额颞颠颡颢颤颥颦颧风飏飐飒飓飔飕飘飙飞飨饤饥饦饧饨饩饪饫饬饭饮饯饰饱饲饴饵饶饷饺饼饿馀馁馂馃馄馅馆馈馊馋馏馐馑馒馓馔馕马驭驮驯驰驱驳驴驶驷驸驹驻驼驾驿骂骄骆骇骋验骏骐骑骗骚骛骜骝骞骟骠骡骢骤骥髅髋髌鬓魇魉鱼鱿鲁鲂鲅鲆鲇鲈鲋鲍鲎鲐鲑鲒鲔鲕鲛鲜鲞鲟鲠鲡鲢鲣鲤鲥鲦鲧鲨鲩鲫鲭鲮鲰鲱鲲鲳鲴鲵鲷鲸鲼鲽鳃鳄鳅鳇鳊鳍鳎鳏鳐鳓鳔鳕鳖鳗鳜鳝鳞鳟鳢鸟鸠鸡鸢鸣鸥鸦鸨鸩鸪鸫鸬鸭鸯鸰鸱鸳鸵鸶鸷鸸鸽鸾鸿鹁鹂鹃鹄鹅鹆鹇鹈鹉鹊鹌鹎鹏鹑鹕鹗鹘鹚鹛鹜鹞鹤鹦鹧鹨鹩鹪鹫鹬鹭鹰鹳麦麸黄黉黩黪黾鼋鼍鼹齐齑齿龀龃龄龅龆龇龈龉龊龋龌龙龚龛龟'))

const TRADITIONAL_ONLY = new Set(Array.from('這們應對時國說見讓認識語書車門東長開關嗎麼兒頭還進過發樣現點愛聽寫讀學習覺腦電話視邊變處從眾優會為與無個務動勢區醫華單賣衛參雙臺葉號後員啟響啞喚團園圍圖圓壞塊堅壇壘牆壯聲殼壺備復夠夾奪奮獎妝婦媽娛婁嬰寧寶實寵審憲宮寬賓尋導壽將爾塵嘗堯層屜屆屬歲豈崗嵐島嶺峽巒嶄鞏幣帥師帳簾幟帶幫廣莊慶廬庫廟廢異棄張彈歸當錄彥徹徑憶懺憂懷態憐總戀懇惡惱悅懸驚懼慘懲憊慚慣憤願懶戲戶撲執擴掃揚擾撫拋搶護報擔擬攏揀擁撥擇掛摯攣挾撓擋掙擠揮撈損撿換搗據擄擲撣攬攙擱摟攪攜攝擺搖攤撐攆擼攢敵斂數齋斕曠曇顯晉曬曉暈暉暫術機殺雜權條來楊極構槍櫃檸標棧棟欄樹檔橋樺槳樁夢檢樓欖櫚櫸檻橫歡歐殲殤殘殞殮殫殯毀畢斃氣氫氬匯漢湯溝沒灃漚瀝淪滄滬濘淚澩瀧瀘瀉潑澤涇潔灑窪浹淺漿澆湞濁測濟瀏渾滸濃潯塗湧濤澇淶漣渦渙滌潤澗漲澀澱淵漬瀆漸澠漁滲溫遊灣濕潰濺滿濾濫濱灘潛瀾滅燈靈災燦爐燉煒點煉熾爍爛燭煙煩燒燁燴燙燼熱煥愛爺牘牽犧犢狀猶狽獨狹獅猙獄獵豬貓獻獺璣瑪瑋環現璽琺瓏瑣瓊瑤電畫暢疇療瘧瘡瘋癢瘓癇癉瘻癟癱癮癩癬癲皚皺盞鹽監蓋盜盤瞘眥睜睞瞼瞞矚矯磯礬礦碼磚硯礪礎碩確礙禮禰禎禱禍稟祿禪離禿稈種積稱穢稅穌穩窮竊竅窯竄窩窺豎競篤筍筆箋籠築篩箏籌簽簡簀篋籜籮簞簫簣簍籃籬籟類秈粵糞糧緊糾紆紅紂纖約級紀紉緯純紕紗綱納縱綸紛紙紋紡紐線練組紳細織終絆紹繹經綁絨結繞繪給絢絳絡絕絞統絹繡綏繼績緒綾續綺緋綽繩維綿綬繃綢綜綻綠綴緙緗緘緬纜緹緲緝緞緩締縷編緣縛縫纏繽縹纓縮繆繚繕罌網羅罰罷羈羨翹聳恥聶聾職聯聰肅腸膚腎腫脹脅膽勝朧腖臚脛膠脈臟臍腦膿腳脫臉臘醃膩騰輿艦艙艱豔藝節蕪蘆葦蒼蘇蘋莖繭荊薦莢蕘蕎薈蕩榮葷熒蕁薺蓀蔭藥萊蓮蒔獲瑩鶯蘿螢營縈蕭薩蔥蔣藍薊蘺蕷驀薔蘞藺藹蘊蘚虜慮虛蟲虯雖蝦蝕蟻螞蠶蠔蜆蠱蠣蟶蠻蟄蛺蟯螄蠐蛻蝸蠟蠅蟈蟬蠍螻蠑蠨銜補襯襖裊襪襲裝襠褌褳襝褲襇褸襤見觀規覓視覽覺覬覦覲覷觸譽謄計訂訃認譏訐訌討讓訕訖訓議訊記講諱謳詎訝訥許訛論訟諷設訪訣證詁訶評詛識詐訴診詆謅詞詔譯詒誆誄試詩詰詼誠誅話誕詬詮詭詢詣諍該詳詫諢詡誡誣語誤誥誘誨說誦請諸諾讀誹課諉誰調諂諒諄談誼謀諜謊諫諧謔謁謂諭讒諳諺諦謎謨謝謠謗謙謐謹謾謫謬譚譜譴谷貝貞負貢財責賢敗賬貨質販貪貧貶購貯貫貳賤貼貴貸貿費賀貽賊賈賄賃賂贓資賅賑賚賒賦賭贖賞賜賠賴贅賺賽贊贈贍贏趙趕趨躍蹌踐蹺蹕躋踴躊蹤躓躑躡蹣躥躁躪軀車軋軌軒轉軛輪軟轟軸軼軫輕軾載轎輔輛輩輝輥輟輻輯輸轅轄輾轆轍轔辭辯辮邊遼達遷過邁運還這進遠違連遲邇跡適選遜遞邏遺遙鄧鄺鄔郵鄒鄴鄰鬱郟鄶鄭鄆酈鄖鄲醞醬釀釋鑑針釘釗釙釕釷釺釧釤釹釩釣鈣鈦鈍鈔鍾鈉鋇鋼鈑鈐鑰欽鈞鎢鉤鈧鈁鈥鈕鈀鈺錢鉦鉗鈷缽鈳鉕鈸鉞鑽鉬鉭鉀鈿鈾鐵鉑鈴鉛鉚鈰鉉鉈鉍鈮鈹鐸銬銠鉺鋩錸鉕銖銥鏟銃銨銀銣鑄鋪鋙錸鋱鏈鏗銷鎖鋰鋯鋤鍋鋯鋨鏽銼鋒鋅銳銻鋃鋟鋦錒錆鍺鍩錯錨錛錡鍀錁錕錫錮鑼錘錐錦鍁錈鍃錇錟錠鍵鋸錳錙鍥鍈鍇鏘鍶鍔鍤鍬鍾鍛鍰鍍鎂鏤鎡鏑鎮鏞鎘鑷鏜鎦鎳鎬鎊鎰鎵鎪鎔鏢鏜鏝鏍鏰鏡鏃鏇鐐鏤鐙鐨鐸鐫鐿鐮鐲鑣鑱鑲長門閂閃閉問闖閏閒間閔悶閘鬧閨聞闥閩閭閥閣閡閱閬閾閹閶閿閻闡闌闊闔闐闕闞隊陽陰陣階際陸隴陳陘陝隕險隨隱隸難雛靂霧霽黴靄靚靜韋韌韓韙韞韜韻頁頂項順須頑顧頓頒頌預顱領頗頸頰頜潁頤頻頹頷穎顆題顎顓顏額顳顛顙顥顫顬顰顴風颯颶颼飄飆飛饗饤飢飯飲餞飾飽飼餌饒餉餃餅餓餘餒餛餡館饋餿饞饅饊饌馬馭馱馴馳驅駁驢駛駟駙駒駐駝駕驛罵驕駱駭騁驗駿騏騎騙騷騖騮騫驃騾驄驟驥髏髖髕鬢魘魎魚魷魯魴鮁鮃鮎鮑鮭鮮鮫鯉鯊鯽鯨鰓鰭鰲鰻鱷鱸鳥鳩雞鳶鳴鷗鴉鴇鴣鶇鸕鴨鴦鴛鴕鴰鴿鴻鵑鵠鵝鵪鵬鵯鵷鵰鶉鶘鶚鶩鶯鶴鶻鶼鷂鷓鷗鷙鷥鷦鷲鷸鷹鷺鸚鸛鸝鸞鹵鹹鹼麥麩黃黌黷黲黽黿鼉鼴齊齏齒齔齦齪齲齷龍龔龕龜'))

function decodeSubtitleSample(buffer: Buffer): string {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf-8')
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return iconv.decode(buffer.subarray(2), 'utf16-le')
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return iconv.decode(buffer.subarray(2), 'utf16-be')
  }

  const detected = String(chardet.detect(buffer) || 'UTF-8').toLowerCase()
  if (detected === 'utf-8' || detected === 'ascii' || detected === 'utf8') {
    return buffer.toString('utf-8')
  }
  try {
    if (!iconv.encodingExists(detected)) return buffer.toString('utf-8')
    const decoded = iconv.decode(buffer, detected)
    const replacements = (decoded.match(/\uFFFD/g) || []).length
    if (replacements > Math.max(2, Math.floor(decoded.length * 0.01))) return buffer.toString('utf-8')
    return decoded
  } catch {
    return buffer.toString('utf-8')
  }
}

function sampleText(text: string): string {
  return String(text || '')
    .replace(/\{\\[^}]*\}/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*Dialogue:\s*(?:[^,]*,){9}/gim, ' ')
    .replace(/\b\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\b/g, ' ')
}

export interface SubtitleSampleAnalysis {
  isChinese: boolean
  variant: 'zh-CN' | 'zh-TW' | 'zh'
  cjkCount: number
  latinCount: number
  cjkRatio: number
}

export function analyzeChineseSubtitleText(text: string): SubtitleSampleAnalysis {
  const sample = sampleText(text)
  const cjkCount = (sample.match(CJK_PATTERN) || []).length
  const latinCount = (sample.match(LATIN_PATTERN) || []).length
  const letterCount = cjkCount + latinCount
  const cjkRatio = letterCount > 0 ? cjkCount / letterCount : 0
  const isChinese = cjkCount >= 6 && (latinCount === 0 || cjkRatio >= 0.12)

  let simplified = 0
  let traditional = 0
  for (const char of sample) {
    if (TRADITIONAL_ONLY.has(char)) traditional += 1
    else if (SIMPLIFIED_ONLY.has(char)) simplified += 1
  }
  let variant: SubtitleSampleAnalysis['variant'] = 'zh'
  if (simplified > traditional * 1.2) variant = 'zh-CN'
  else if (traditional > simplified * 1.2) variant = 'zh-TW'

  return { isChinese, variant, cjkCount, latinCount, cjkRatio }
}

export async function readSubtitleSample(filePath: string): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    const info = await stat(filePath)
    if (!info.size) return ''
    handle = await open(filePath, 'r')
    const length = Math.min(SAMPLE_CHUNK_BYTES, info.size)
    const buffer = Buffer.alloc(length)
    const result = await handle.read(buffer, 0, length, 0)
    return decodeSubtitleSample(buffer.subarray(0, result.bytesRead))
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => {})
  }
}

export async function analyzeSubtitleFileLanguage(filePath: string): Promise<SubtitleSampleAnalysis | null> {
  const text = await readSubtitleSample(filePath)
  if (text == null) return null
  return analyzeChineseSubtitleText(text)
}
