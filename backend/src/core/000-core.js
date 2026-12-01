/* implant-plan API + site — Cloudflare Worker (D1 binding: DB) */
const PW_HASH={}; /* dm1: no built-in passwords */
const IMPORT_KEY='';
const SENDER='';
const DEFAULT_PRICES = {
  imp:   { bp: { ir: '', ko: '', it: '', sw: '' } }, // پایه ایمپلنت، تعرفه جراحی هر پایه (سوئیسی = نئوپروز)
  crw:   { price: '' },  // فقط روکش، هر واحد (پروتز)
  pon:   { price: '' },   // پونتیک، هر واحد (پروتز)
  gbr:   { price: '' },   // GBR، هر واحد
  vip_cgf: { price: '' },       // جراحی VIP: CGF، هر واحد
  vip_mem: { price: '' },       // جراحی VIP: ممبران و تگ، هر واحد
  sin_o: { price: '' },   // سینوس باز، هر طرف
  sin_c: { price: '' },   // سینوس بسته، هر طرف
  alv:   { price: '' },   // آلوئولوپلاستی، هر ½ فک
  ram:   { price: '' },   // بلاک راموس، هر واحد (جدول: ۸ تا ۱۱ میلیون)
  fgg:   { price: '' },  // FGG، هر ⅓ فک
  tmp:   { price: '' },   // روکش موقت، هر دندان (PMMA و Essix)
  surg_c: { price: '' },        // جراحی نیش نهفته، هر دندان
  surg_w: { price: '' },        // جراحی عقل نهفته، هر دندان
  ext: { price: '' }, aox: { price: '' }, cbct: { price: '' }, anes: { price: '' },
  ovd:   { bp: { ir: '', ko: '', it: '', sw: '' } }
};
const DEFAULT_SETTINGS = {
  recipient: '',
  clinic: "کلینیک نمونه",
  doctor: '',
  phone: ''
};