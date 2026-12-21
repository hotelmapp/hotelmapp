// Shared FAQ matching vocabulary. Never use partial catalogue search to issue a reply.
const simplified = {
    车: '車',
    时: '時',
    询: '詢',
    价: '價',
    钱: '錢',
    购: '購',
    买: '買',
    间: '間',
    费: '費',
    语: '語',
    两: '兩',
    几: '幾',
    场: '場',
    点: '點',
    后: '後',
    号: '號',
    预: '預',
    订: '訂',
    单: '單',
    个: '個',
    带: '帶',
    饭: '飯',
    话: '話',
    么: '麼',
    吗: '嗎',
    门: '門',
    让: '讓',
    应: '應',
    规: '規',
    则: '則',
    脑: '腦',
    库: '庫',
    认: '認',
    测: '測',
    试: '試',
    营: '營',
    优: '優',
    儿: '兒',
    编: '編',
    问: '問',
    变: '變',
    动: '動',
    厅: '廳',
    额: '額',
    台: '臺',
    檯: '臺',
    识: '識',
    运: '運',
    当: '當',
    约: '約',
    务: '務',
    办: '辦',
    网: '網',
    贴: '貼',
    发: '發',
    查: '查',
    叙: '敘',
    准: '準',
    确: '確',
    没: '沒',
    总: '總',
    览: '覽',
    状: '狀',
    态: '態',
    销: '銷',
    权: '權',
    与: '與',
    柜: '櫃',
    数: '數',
    据: '據',
    经: '經',
    宠: '寵',
    猫: '貓',
    导: '導',
    烟: '煙',
    设: '設',
    备: '備',
    视: '視',
    电: '電',
    开: '開',
    证: '證',
    报: '報',
    关: '關',
    员: '員',
    资: '資',
    张: '張',
    阳: '陽',
    补: '補',
    奖: '獎',
    过: '過',
    连: '連',
    续: '續',
    叠: '疊',
    铺: '鋪',
    长: '長',
    请: '請',
    乐: '樂',
    游: '遊',
    简: '簡',
    双: '雙',
    联: '聯',
    实: '實',
    围: '圍',
    炉: '爐',
    热: '熱',
    岁: '歲',
    仅: '僅',
    坏: '壞',
    图: '圖',
    梦: '夢',
    标: '標',
    婴: '嬰',
    湿: '濕',
    临: '臨',
    险: '險',
    垫: '墊',
    饮: '飲',
    无: '無',
    宝: '寶',
    头: '頭',
    转: '轉',
    达: '達',
    类: '類',
    复: '複',
    写: '寫',
    区: '區',
    许: '許',
    东: '東',
    节: '節',
    来: '來',
    递: '遞',
    终: '終',
    专: '專',
    审: '審',
    适: '適',
    频: '頻',
    国: '國',
    银: '銀',
    线: '線',
    书: '書',
    账: '帳',
    传: '傳',
    该: '該',
    满: '滿',
    对: '對',
    币: '幣',
    钟: '鐘',
    装: '裝',
    离: '離',
    纸: '紙',
    楼: '樓',
    见: '見',
    内: '內',
    铁: '鐵',
    剂: '劑',
    择: '擇',
    亲: '親',
    换: '換',
    遗: '遺',
    够: '夠',
};
export const normalized = (term) => term
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s，。、!?？～,]/g, '')
    .replace(/[\u3400-\u9fff]/g, (c) => simplified[c] || c);
export const lookupNames = (r) => [r.title, ...(r.aliases || '').split(/[,，、]/)].map(normalized).filter(Boolean);
export function findRules(s, term) {
    const q = normalized(term);
    if (!q)
        return [];
    const only = (id) => s.rules.filter((r) => r.id === id);
    const exact = s.rules.filter((r) => normalized(r.title) === q);
    if (exact.length)
        return exact;
    const nights = /夜間|半夜|深夜|凌晨|夜裡|晚上(?:1[01]|十)|2[23][:點時]|22點後/.test(q);
    if (/故障|不冷|沒熱水|冷氣壞|打不開|無法開機|門鎖壞|壞了|不會動|沒反應|沒有熱水/.test(q) &&
        /設備|冷氣|電視|門鎖|熱水|冷暖氣|房門/.test(q))
        return only(nights ? 'night-repair' : 'repair');
    if (nights && /訂房|訂一間|有房/.test(q) && !/已經|已訂|訂好|已預|有訂|已經訂/.test(q))
        return only('night-book');
    if (/補助|獎助|加碼|生日券|壽星|taiwanpass|臺灣pass|住宿券|國旅|旅遊補貼|三項疊加/.test(q)) {
        if (/疊加|上限|合併|加總|三項|一起用|抵到|一起使|3000|總折抵/.test(q))
            return only('aid-stack');
        if (/生日|壽星/.test(q))
            return only('aid-birthday');
        if (/pass|通行證/.test(q))
            return only('aid-pass');
        if (/證件|身分證|健保|核銷/.test(q))
            return only('aid-register');
        if (/agoda|booking|trip\.|ota|第三方|訂房管道|訂房平臺|平臺訂|官網訂/.test(q))
            return only('aid-channels');
        if (/幾次|次數|重複|每人|一次|第二次|限用/.test(q))
            return only('aid-times');
        if (/金額|幾晚|第一晚|第二晚|第三晚|2晚|3晚|首晚|多少|兩晚|連住|折抵/.test(q))
            return only('aid-amount');
        if (/登錄|申請|註冊|qr/.test(q))
            return only('aid-register');
        return only('aid-period');
    }
    if (/停車|車位|車子|停到|停幾|停放|特約場/.test(q) &&
        /折抵|時段|停到|停多久|退房|過夜|隔天|隔日|截止|跨場|交替|換場|停幾點/.test(q))
        return only('time');
    if (/早餐|早午餐|breakfast/.test(q) && /小孩|兒童|小朋友|幼兒|小童/.test(q) && !/嬰兒床/.test(q))
        return only('child');
    if (/床墊|寢具|枕頭/.test(q))
        return only(/買|售|賣|型號|品牌|牌子|價錢|多少|尺寸|哪一牌/.test(q) ? 'buy-bedding' : 'mattress');
    if (/訂單爭議|客訴|投訴|轉真人|轉人工|真人客服/.test(q))
        return only('handoff');
    if (/退款|退費|退訂金|取消.*(?:費|扣|錢)/.test(q))
        return only('refund');
    if (/取消|更改訂單|改訂單|修改訂房/.test(q) && /訂|住宿|官網|agoda|booking|平臺|ota/.test(q))
        return only('change');
    if (/行李/.test(q) && /寄|保管|放|拿|取|存/.test(q))
        return only('luggage');
    if (/停車場.*(?:門牌|地址|客服|電話|無法進出|無法出場)/.test(q))
        return only('parking-help');
    if (/最晚.*退房|最遲.*退房/.test(q))
        return [...only('stay'), ...only('checkout')];
    if (/延遲退房|延後退房|延退|晚退|晚點.*退房|多住一小時/.test(q))
        return only('checkout');
    if (/提早入住|提前入住|提早.*進房/.test(q))
        return only('early');
    if (/房型|哪.*房|雙人房|家庭房|經濟房|雙床房|露臺|浴缸|兩小床|雙床|雙床房|幾人房|夢想地圖|樂活旅途|樂遊旅途|城市伴侶|環遊城市|簡約旅行/.test(q)) {
        const rooms = s.rules.filter((r) => r.id.startsWith('room-'));
        const requested = rooms.filter((r) => lookupNames(r).some((k) => q.includes(k)));
        if (requested.length)
            return requested;
        if (/家庭房|家庭套房|四人房|六人房/.test(q)) return only('room-family');
        if (/夢想地圖|樂活旅途|樂遊旅途|城市伴侶|簡約旅行|經濟房/.test(q)) return [];
        if (/浴缸|泡澡/.test(q))
            return only('room-city');
        if (/兩小床|雙床|併床/.test(q))
            return only('room-twin');
        if (/便宜|經濟|預算/.test(q))
            return rooms.filter((r) => ['room-economy', 'room-simple'].includes(r.id));
        if (/露臺/.test(q))
            return rooms.filter((r) => ['room-city', 'room-lohas', 'room-travel'].includes(r.id));
        if (/有哪些|有什麼|全部|所有|幾種|介紹|列表|怎麼選|哪幾種/.test(q) || q === '房型')
            return rooms;
    }
    if (/嬰兒床|澡盆|床圍|消毒鍋|寶寶床/.test(q))
        return only('baby');
    if (/浴缸|泡澡/.test(q))
        return only('room-city');
    if (/加床|多一張床/.test(q))
        return only('bed');
    if (/洗衣|烘衣|烘乾機|微波爐/.test(q))
        return only('laundry');
    if (/公.*特約|特約公|企業.*優惠/.test(q))
        return only('company');
    if (/預先點|先.*點餐|早餐.*預[約訂點]|需要先點/.test(q))
        return only('preorder');
    if (/^(?:.*(?:早餐|早午餐))?(?:可以)?外帶(?:嗎)?$/.test(q))
        return only('menu');
    if (/取消.*(?:費用|收費)|退訂規則/.test(q))
        return only('refund');
    if (/兒童|小孩|小朋友/.test(q) && /加收|住.*價格|住宿費用|兒童費/.test(q))
        return [];
    const named = s.rules.filter((r) => lookupNames(r).some((k) => k.length >= 2 && q.includes(k)));
    if (named.length)
        return named;
    if (/早餐.*(?:四種|哪幾|幾種|幾款|哪四|口味|有什麼|吃什麼|有哪些)|(?:哪四|哪幾|幾款).*早餐/.test(q))
        return only('menu');
    if (/幾點.*(?:入|退)房|幾點.*入住|幾點.*離開|入住.*幾點|幾點.*checkin/.test(q) &&
        !/早餐|車位|停車|晚到|晚上|夜間/.test(q))
        return only('stay');
    if (/^(?:停車|停車場)$/.test(q))
        return only('reserve');
    if (/^(?:住宿|訂房)補貼/.test(q))
        return only('aid-period');
    if (/(怎麼|可以|如何)訂房|如何預訂|預[定訂].{0,6}房|預[訂定]住宿/.test(q))
        return only('website');
    if (/餐廳|附近有.*吃|推薦.*美食|燒肉|火鍋/.test(q) && !/早餐|早午餐/.test(q))
        return only('food');
    if (/清潔|打掃/.test(q) && !/費|抽菸|吸菸/.test(q))
        return only('clean');
    if (/付款|支付/.test(q) && !/發票/.test(q))
        return only('payment');
    if (/(如何|怎麼)去|附近有什麼/.test(q) && /逢甲|景點/.test(q))
        return only('places');
    const rule = (id) => s.rules.find((r) => r.id === id);
    const matched = [];
    function pick(id) {
        let item = rule(id);
        if (item && !matched.includes(item))
            matched.push(item);
    }
    if (/停車|車位|車子|臺車|開車|車號|停放|parking|停到|停幾|折抵/.test(q)) {
        if (/折抵|幾點|時段|停到|停多久|退房|停幾|過夜|隔天|隔日|截止/.test(q))
            pick('time');
        if (/兩|二|2|收費|費用|免費|車號|登[錄記]|多少錢/.test(q) && !matched.length)
            pick('cars');
        if (/位置|怎麼走|哪裡|地圖|導航|智[惠慧]街|全國|配合|特約/.test(q))
            pick('lot');
        if (/預[定約留]|保留|停滿|留.*位/.test(q))
            pick('reserve');
    }
    if (/早[餐饭飯]|吃完|用餐|點餐|breakfast|吃素|素食/.test(q)) {
        if (/小孩|兒童|小朋友|幼兒/.test(q))
            pick('child');
        else if (/加[購買]|[買賣]|費用|價格|價錢|多少|沒[有含附]|不[含附]|售價/.test(q))
            pick('extra');
        else if (/菜單|外帶|素|餐點|選擇/.test(q))
            pick('menu');
        else
            pick('breakfast');
    }
    if (/晚到|晚[上間].*(到|入住|抵達|checkin)|半夜|夜[裡間]|凌晨|自助入住|晚.*到|22[點時:]|23[點時:]|深夜|latecheck/.test(q))
        pick('late');
    if (/提前|提早|入住時間|退[房宿]|幾點入住|checkin|checkout/.test(q) && !matched.length)
        pick('stay');
    if (/聯絡|電話|地址|飯店在哪|服務時間/.test(q) && !matched.length)
        pick('contact');
    if (matched.length)
        return matched;
    return [];
}

const routeIds = {
  parking_fee:"cars",parking_availability:"reserve",parking_reservation:"reserve",parking_process:"reserve",
  parking_partner_location:"lot",parking_location:"lot",subsidy_booking_channel:"aid-channels",
  subsidy_amount:"aid-amount",subsidy_participation_limit:"aid-times",subsidy_birthday_voucher:"aid-birthday",
  subsidy_taiwan_pass:"aid-pass",subsidy_stacking:"aid-stack",subsidy_period:"aid-period",
  late_checkout:"checkout",check_out:"stay",check_in:"stay",luggage:"luggage",front_desk_contact:"contact",
  baby_equipment:"baby",payment:"payment"
};
const meal=new Set(["breakfast","extra","menu","brunch","vegetarian","preorder"]);
const transport=new Set(["reserve","cars","time","lot","parking-alt"]);
const checkoutContext=/退房(?:後|之後|以後|當天|當日|那天|那日|了)/;
// A guest can ask how long they may park without saying 停車. Avoid
// interpreting an interruption to a hotel service as a parking question.
function asksParkingLimit(q) {
  if (/暫停|暂停|維修|停電|停水|進出異常|無法出場|柵欄|故障/.test(q)) return false;
  const lot=/停車|車位|車子|停放|智[惠慧]街|全國電子/.test(q);
  if (lot && /幾點.{0,4}離場|離場.{0,4}幾點|最晚離場|停車(?:最晚)?(?:可以|能)?到幾點/.test(q)) return true;
  const implied=checkoutContext.test(q) || /免費停/.test(q) ||
    /^(?:請問|想請問|請問一下)?(?:最晚|最多|還|還能)?(?:可以|能|可)?停/.test(q);
  return (lot || implied) &&
    /停(?:車|放)?(?:(?:到|至)(?:幾點|何時|幾時|什麼時候|甚麼時候|當天|隔天|隔日|翌日|明天|中午|下午|上午|晚上|[0-9])|多久|幾個?小時)/.test(q);
}
export function approvedMatches(message, grounding, list) {
  if (!list.length || grounding?.semanticRoute?.clarificationNeeded ||
      ["complaint","acknowledgement"].includes(grounding?.topic))return [];
  const q=normalized(message);
  if(!q||/轉人工|找真人|客訴|申訴|緊急|報警|救護|幫我取消|幫我訂|訂單編號|信用卡號|驗證碼|失竊|密碼|emergency|chargeback|speaktoahuman/.test(q))return [];
  const direct=list.find(r=>lookupNames(r).some(name=>name.length>=2&&q===name));
  if(direct)return [direct];
  const match=new Map();
  const add=r=>{if(r)match.set(r.id,r)};
  const find=id=>list.find(r=>r.id===id);
  const items=grounding?.groundings||[grounding||{}];
  const raw=findRules({rules:list},message);
  const isMeal=/早[餐飯]|breakfast|朝食|조식/.test(q)||items.some(g=>g.topic==='breakfast');
  const parkingLimit=!!find('time') && asksParkingLimit(q);
  const afterCheckout=parkingLimit && checkoutContext.test(q) && !/幾點退房|退房時間/.test(q);
  const isParking=parkingLimit||/停車|車位|parking|駐車|주차/.test(q)||items.some(g=>g.topic==='parking');
  for (const r of raw) {
    if (afterCheckout && r.id==='stay') continue;
    if (r.id==="website" && (grounding?.bookingDates||/\d{1,2}[月/.-]\d{1,2}/.test(q)))continue;
    if (r.id==="stay" && /晚到|自助|晚上|夜間|延後|延遲|提早|提前|early|late/.test(q))continue;
    if (r.id==="contact" && /停車場|停車客服/.test(q))continue;
    if(!meal.has(r.id)&&!transport.has(r.id))add(r);
  }
  if(isMeal&&!/小孩|兒童|小朋友|小童|child|kid|子供|어린/.test(q)){
    const target=/素食|吃素|蛋奶素|vegetarian/.test(q)?'vegetarian':
      /提前點|先點|預訂早餐|preorder/.test(q)?'preorder':
      /菜單|幾款|餐點|吃什麼|menu/.test(q)?'menu':
      /形式|自助|buffet/.test(q)?'brunch':
      /費用|加購|收費|價格|價錢|多少|怎麼賣|沒含|沒附|不含早|howmuch|price|cost|addbreakfast|料金|いくら|가격/.test(q)?'extra':'breakfast';
    add(find(target));
    if(target==='breakfast' && /^(?:有|請問|請問有|請問一下)?早餐(?:嗎|呢)?$/.test(q))add(find('extra'));
    if(target==='extra'&&/供應時間|早餐時間|幾點吃|幾點開始|servinghours/.test(q))add(find('breakfast'));
  }
  if(isParking&&!/進出異常|無法出場|柵欄|故障/.test(q)){
    const parking=items.find(g=>g.topic==='parking');
    const id=parkingLimit||/折抵|停到|可停多久|隔日|隔天|跨場|交替|時段|untilwhen|validuntil/.test(q)?'time':
      /智[惠慧]街/.test(q)?'parking-alt':
      /第二|兩臺|兩台|二臺|二台|2台|費用|收費|車號|免費|停車費|freeparking|fee|secondcar|料金/.test(q)?'cars':
      /哪裡|位置|地圖|特約|parkinglot|where/.test(q)?'lot':
      routeIds[parking?.intent]||'reserve';
    add(find(id));
  }
  for(const g of items) {
    if(afterCheckout && g.topic==='check_out')continue;
    if(['parking','breakfast','booking'].includes(g.topic))continue;
    if(g.topic==='subsidy'&&/date_applicability|third_night|eligibility/.test(g.intent)) {
      for (const id of match.keys()) if(id.startsWith('aid-'))match.delete(id);
      continue;
    }
    if((g.topic==='check_in'||g.topic==='check_out')&&/晚到|自助|晚上|夜間|延後|延遲|提早|提前|early|late/.test(q))continue;
    if(g.topic==='room_type'&&/familyroom|ファミリー|패밀리/.test(q))add(find('room-family'));
    if(g.topic==='room_type'&&/mattress|床墊/.test(q))add(find('mattress'));
    if(g.topic==='subsidy'&&[...match.keys()].some(id=>id.startsWith('aid-')))continue;
    if(g.topic==='front_desk_contact'&&isParking)continue;
    add(find(routeIds[g.intent]||routeIds[g.topic]));
  }
  for(const r of list)if(r.id.startsWith('rule-')&&lookupNames(r).some(n=>n.length>=2&&q.includes(n)))add(r);
  return [...match.values()].slice(0,5);
}
