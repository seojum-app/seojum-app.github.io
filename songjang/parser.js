/* 송장 자동 입력 v1 — 규칙 기반 추출기 (AI 연결 전 1차 버전)
   문자·카톡 주문 텍스트 → [{name, phone, address, item, copies, note}] */
(function (root) {
  const PHONE_RE = /(01[016789])[^\d가-힣a-zA-Z\n]{0,3}(\d{3,4})[^\d가-힣a-zA-Z\n]{0,3}(\d{4})(?!\d)/g;
  const NUM_WORD = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5, '여섯': 6 };
  const REGION = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주',
    '충청북도', '충청남도', '전라북도', '전라남도', '경상북도', '경상남도', '전북특별자치도', '강원특별자치도', '제주특별자치도'];
  // 주소 시작 후보: 시·도 이름, 또는 'OO시'/'OO군'/'OO구' 단어
  const ADDR_START_RE = new RegExp('(' + REGION.join('|') + ')(?:특별시|광역시|특별자치시|특별자치도|도|시)?\\s*|[가-힣]{1,4}(?:시|군)\\s+[가-힣]', 'g');
  const NAME_STOP = new Set(['수고', '감사', '주문', '부탁', '드려요', '입니다', '이요', '해요', '송장', '택배', '양념', '포함', '아파트', '빌라', '호', '동']);

  const HINT_RE = /([가-힣]{2,4})\s*송장\s*(\d+|한|하나|두|둘|세|셋|네|넷|다섯|여섯)\s*(개|장|부|건)?/g;
  const SURNAMES = new Set('김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나엄원채천방공현함변염여추도석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경'.split(''));

  function fmtPhone(a, b, c) { return `${a}-${b}-${c}`; }

  function findAddrStart(s) {
    ADDR_START_RE.lastIndex = 0;
    const m = ADDR_START_RE.exec(s);
    return m ? m.index : -1;
  }

  // 주소 끝에 붙은 이름(2~4자 한글) 떼어내기
  function splitName(beforePhone) {
    let t = beforePhone.replace(/[\s,]+$/, '');
    const m = t.match(/([가-힣]{2,4})\s*$/);
    if (!m) return { rest: t, name: '' };
    let name = m[1];
    if (NAME_STOP.has(name) || /(로|길|동|호|층|리|읍|면|가|번지|아파트|빌라|타운|맨션|오피스텔|센터|실)$/.test(name) && m.index > 0 && !/\s$/.test(t.slice(0, m.index))) {
      // 앞이 공백이 아니면 주소 단어의 일부일 가능성 → 이름 아님
      return { rest: t, name: '' };
    }
    // '1501호 김수진' 처럼 공백으로 떨어진 경우 또는 '1김쌍일'처럼 숫자 뒤 붙은 경우
    let prev = t.slice(0, m.index);
    // '이 인자'처럼 성과 이름 사이가 띄어진 경우
    const sm = prev.match(/(^|\s)([가-힣])\s+$/);
    let joined = false;
    if (sm && SURNAMES.has(sm[2]) && name.length <= 3) { name = sm[2] + name; prev = prev.slice(0, prev.length - sm[0].length + sm[1].length); joined = true; }
    if (/[\d)\]]$/.test(prev) || /\s$/.test(prev) || prev === '') {
      // 숫자 뒤에 바로 붙은 이름: '30-1김쌍일' → 이름 앞 1글자가 숫자면 그대로 분리
      return { rest: prev.replace(/\s+$/, ''), name, weak: joined };
    }
    // 공백 없이 한글 뒤에 붙은 경우(예: '수술실하미옥') — 확신 낮음, 마지막 3자를 이름으로
    if (name.length >= 3) return { rest: prev + name.slice(0, name.length - 3), name: name.slice(-3), weak: true };
    return { rest: t, name: '' };
  }

  function parseCopies(text) {
    const m = text.match(/송장\s*(\d+|한|하나|두|둘|세|셋|네|넷|다섯|여섯)\s*(개|장|부|건)?/);
    if (!m) return null;
    return /\d/.test(m[1]) ? parseInt(m[1], 10) : NUM_WORD[m[1]];
  }

  function cleanAddr(a) {
    return a.replace(/^\s*\d+[.)]\s*/, '')
      .replace(/\s+/g, ' ')
      .replace(/\s*,\s*$/, '')
      .replace(/^[\s,·]+/, '')
      .trim();
  }

  function addrStatus(addr) {
    if (!addr) return 'red';
    const hasRegion = findAddrStart(addr) === 0;
    const hasRoad = /(로|길)\s*\d+/.test(addr) || /(동|리|가)\s*\d+(-\d+)?/.test(addr) || /\d+번지/.test(addr);
    if (hasRegion && hasRoad) return 'green';
    if (hasRoad || hasRegion) return 'yellow';
    return 'red';
  }

  /* text 전체 → 주문 목록 */
  function parseOrders(text) {
    const src = (text || '').replace(/\r/g, '');
    const out = [];
    const copyHints = []; // 이름만 있는 '○○송장 두개' 지시
    let last = 0, m;
    PHONE_RE.lastIndex = 0;
    while ((m = PHONE_RE.exec(src))) {
      const chunk = src.slice(last, m.index);
      last = PHONE_RE.lastIndex;
      const phone = fmtPhone(m[1], m[2], m[3]);
      const flat = chunk.replace(HINT_RE, ' ').replace(/\n+/g, ' ').replace(/^[\s,.]*(수고|감사|고맙)[가-힣]*[.!~^ ]*/, '');
      // 이전 주문 뒤 꼬리말 제거: 마지막 주소 시작점 기준
      const aStart = findAddrStart(flat);
      let item = '', body = flat;
      if (aStart > 0) { item = flat.slice(0, aStart).replace(/^\s*[\d.)\s]*/, '').trim(); body = flat.slice(aStart); }
      const { rest, name, weak } = splitName(body);
      const address = cleanAddr(rest);
      const row = { name, phone, address, item: item.trim(), copies: 1, weakName: !!weak };
      const c = parseCopies(flat); if (c) row.copies = c;
      row.status = addrStatus(address);
      if (!name || weak) row.status = row.status === 'green' ? 'yellow' : row.status;
      out.push(row);
    }
    // 전화번호 없는 줄에서 '이름송장 두개' 같은 지시 찾기
    let hm; HINT_RE.lastIndex = 0;
    while ((hm = HINT_RE.exec(src))) copyHints.push({ name: hm[1], n: /\d/.test(hm[2]) ? +hm[2] : NUM_WORD[hm[2]] });
    copyHints.forEach(h => { const r = out.find(o => o.name === h.name); if (r) { r.copies = h.n; r.copyNote = `'${h.name}송장 ${h.n}개' 지시 반영`; } });
    return out;
  }

  const api = { parseOrders, addrStatus, fmtPhone };
  if (typeof module !== 'undefined') module.exports = api; else root.SJParser = api;
})(this);
