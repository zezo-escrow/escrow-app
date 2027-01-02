// نصوص السيرفر (إشعارات، إيميلات، حالات، أخطاء) بثلاث لغات.
// المفتاح هو النص العربي بالظبط زي ما هو في الكود، والقيم بتتنفذ بـ {0} {1} ...
const T = {
  // ===== حالات الأوردر =====
  'الأوردر اتفتح ومستني حجز السلك': { en: 'Order opened, waiting for the silk to be held', tr: 'Sipariş açıldı, ipeğin tutulması bekleniyor' },
  'السلك اتحجز ومستني تحويل الفلوس': { en: 'Silk held, waiting for the money transfer', tr: 'İpek tutuldu, para transferi bekleniyor' },
  'الفلوس اتحولت ومستني تسليم السلك': { en: 'Money sent, waiting for the silk delivery', tr: 'Para gönderildi, ipek teslimatı bekleniyor' },
  'الأوردر خلص': { en: 'Order completed', tr: 'Sipariş tamamlandı' },
  'الأوردر اتلغى': { en: 'Order canceled', tr: 'Sipariş iptal edildi' },

  // ===== إشعارات =====
  'طلب لسه مستني موافقتك: {0} على {1}. لو مش هتوافق ارفضه عشان الكمية ترجع للسوق.':
    { en: 'A request is still waiting for your approval: {0} on {1}. If you will not accept it, reject it so the quantity goes back to the market.',
      tr: 'Bir talep hâlâ onayını bekliyor: {0}, {1}. Kabul etmeyeceksen reddet, miktar pazara dönsün.' },
  'أوردر {0} واقف من أكتر من 10 ساعات: {1}. حوّل {2} وسجّل التحويل من صفحة الأوردر.':
    { en: 'Order {0} has been standing for over 10 hours: {1}. Send {2} and record the transfer from the order page.',
      tr: '{0} numaralı sipariş 10 saatten fazla bekliyor: {1}. {2} gönder ve sipariş sayfasından transferi kaydet.' },
  'أوردر {0} {1} ({2} / {3}).': { en: 'Order {0} {1} ({2} / {3}).', tr: 'Sipariş {0} {1} ({2} / {3}).' },
  'فلوس أوردر {0} اتأكدت، والدور على تسليم السلك. الوسيط مستنيك.':
    { en: 'The money for order {0} is confirmed, and the silk delivery is next. The middleman is waiting for you.',
      tr: '{0} numaralı siparişin parası onaylandı, sıra ipek teslimatında. Aracı seni bekliyor.' },
  'اتستخدم كود استرجاع للدخول على حسابك. فاضل {0} كود. اعمل أكواد جديدة من الإعدادات لو خلصوا.':
    { en: 'A recovery code was used to sign in to your account. {0} codes left. Generate new ones from settings if they run out.',
      tr: 'Hesabına giriş için bir kurtarma kodu kullanıldı. {0} kod kaldı. Biterse ayarlardan yeni kodlar oluştur.' },
  'طلبك على إعلان {0} ({1}) اترفض. تقدر تطلب من إعلان تاني.':
    { en: 'Your request on the {0} listing ({1}) was rejected. You can request from another listing.',
      tr: '{0} ilanındaki talebin ({1}) reddedildi. Başka bir ilandan talep edebilirsin.' },
  'أوردرك {0} اتفتح على {1} ({2}). الوسيط {3} هيتابع الخطوات.':
    { en: 'Your order {0} is open on {1} ({2}). The middleman {3} will follow the steps.',
      tr: '{0} numaralı siparişin {1} üzerinde açıldı ({2}). Aracı {3} adımları takip edecek.' },
  'أوردر {0} اتفتح على إعلانك في {1}. الوسيط {2} بدأ الخطوات.':
    { en: 'Order {0} is open on your listing on {1}. The middleman {2} has started the steps.',
      tr: '{0} numaralı sipariş {1} sunucusundaki ilanında açıldı. Aracı {2} adımlara başladı.' },
  'أوردر جديد مستني وساطتك: {0} — {1} على {2}.':
    { en: 'A new order is waiting for your escrow: {0} — {1} on {2}.', tr: 'Yeni bir sipariş aracılığını bekliyor: {0} — {1}, {2}.' },
  'طلبك اتبعت لصاحب الإعلان: {0} على {1} بـ{2}. مستني موافقته.':
    { en: 'Your request was sent to the listing owner: {0} on {1} for {2}. Waiting for their approval.',
      tr: 'Talebin ilan sahibine gönderildi: {0}, {1} üzerinde {2}. Onayı bekleniyor.' },
  'طلب أوردر جديد: {0} طلب {1} من إعلان {2} بـ{3}. لسه مستني موافقة صاحب الإعلان.':
    { en: 'New order request: {0} asked for {1} from the {2} listing for {3}. Still waiting for the listing owner to approve.',
      tr: 'Yeni sipariş talebi: {0}, {2} ilanından {3} karşılığında {1} istedi. İlan sahibinin onayı bekleniyor.' },
  'تحويلك على أوردر {0} اتسجل. مستني الوسيط يأكد إن الفلوس وصلت.':
    { en: 'Your transfer on order {0} is recorded. Waiting for the middleman to confirm the money arrived.',
      tr: '{0} numaralı siparişteki transferin kaydedildi. Aracının parayı onaylaması bekleniyor.' },
  'فلوس أوردر {0} اتأكدت عند الوسيط. جهّز تسليم السلك.':
    { en: 'The money for order {0} is confirmed by the middleman. Get the silk ready for delivery.',
      tr: '{0} numaralı siparişin parası aracı tarafından onaylandı. İpeği teslimata hazırla.' },
  'تحويلك على أوردر {0} اتأكد. الأوردر ماشي في خطواته.':
    { en: 'Your transfer on order {0} is confirmed. The order is moving through its steps.',
      tr: '{0} numaralı siparişteki transferin onaylandı. Sipariş adımlarında ilerliyor.' },
  'تحويلك على أوردر {0} اترفض. راجع المبلغ أو المرجع وابعته تاني.':
    { en: 'Your transfer on order {0} was rejected. Check the amount or the reference and send it again.',
      tr: '{0} numaralı siparişteki transferin reddedildi. Tutarı veya referansı kontrol edip yeniden gönder.' },
  'اتفتح نزاع على أوردر {0} بسبب: {1}. المسؤول هيراجعه.':
    { en: 'A dispute was opened on order {0} because: {1}. The admin will review it.',
      tr: '{0} numaralı siparişte bir itiraz açıldı, sebep: {1}. Yönetici inceleyecek.' },
  'نزاع أوردر {0} اتحل: {1}.': { en: 'The dispute on order {0} is resolved: {1}.', tr: '{0} numaralı siparişteki itiraz çözüldü: {1}.' },
  'حالة الأوردر {0} بقت: {1}': { en: 'Order {0} is now: {1}', tr: '{0} numaralı sipariş artık: {1}' },
  'الأوردر اتلغى': { en: 'The order was canceled', tr: 'Sipariş iptal edildi' },
  'الأوردر رجع زي ما كان': { en: 'The order went back to how it was', tr: 'Sipariş eski haline döndü' },
  'تم التسليم': { en: 'Delivered', tr: 'Teslim edildi' },

  'صاحب الإعلان وافق على طلبك.\nرقم الأوردر: {0}\nالسيرفر: {1}\nالكمية: {2}\nالقيمة: {3} {4}\nالوسيط: {5}\n\nافتح التطبيق واتابع خطوات الأوردر.':
    { en: 'The listing owner accepted your request.\nOrder: {0}\nServer: {1}\nQuantity: {2}\nValue: {3} {4}\nMiddleman: {5}\n\nOpen the app to follow the order steps.',
      tr: 'İlan sahibi talebini kabul etti.\nSipariş: {0}\nSunucu: {1}\nMiktar: {2}\nTutar: {3} {4}\nAracı: {5}\n\nSipariş adımlarını takip etmek için uygulamayı aç.' },
  '{0} طلب {1} من إعلانك على سيرفر {2}.\nقيمة الصفقة: {3} {4}.\nافتح التطبيق من «طلباتي» توافق أو ترفض. الأوردر مش هيتفتح غير لما توافق.':
    { en: '{0} asked for {1} from your listing on {2}.\nDeal value: {3} {4}.\nOpen the app, My orders, to accept or reject. The order only opens once you accept.',
      tr: '{0}, {2} sunucusundaki ilanından {1} istedi.\nİşlem tutarı: {3} {4}.\nKabul veya ret için uygulamada Siparişlerim bölümünü aç. Sipariş ancak kabul edilince açılır.' },
  'حالة الأوردر {0} بقت: {1}\nالسيرفر {2} — {3}.\n\nافتح التطبيق تشوف التفاصيل والخطوة الجاية.':
    { en: 'Order {0} is now: {1}\nServer {2} — {3}.\n\nOpen the app to see the details and the next step.',
      tr: '{0} numaralı sipariş artık: {1}\nSunucu {2} — {3}.\n\nAyrıntıları ve sonraki adımı görmek için uygulamayı aç.' },
  // ===== إيميلات =====
  'كود التفعيل بتاعك في Sro Market: {0}\n\nالكود صالح 15 دقيقة.':
    { en: 'Your Sro Market activation code: {0}\n\nThe code is valid for 15 minutes.',
      tr: 'Sro Market etkinleştirme kodun: {0}\n\nKod 15 dakika geçerlidir.' },
  'أهلاً {0},\n\nطلبنا منك تغيير باسورد حسابك في Sro Market. اضغط اللينك ده عشان التغيير يسري:\n{1}\n\nاللينك صالح ساعة واحدة. لو مش انت اللي طلبته، اتجاهل الرسالة وباسوردك هيفضل زي ما هو.':
    { en: 'Hi {0},\n\nWe were asked to change the password on your Sro Market account. Open this link to make the change:\n{1}\n\nThe link is valid for one hour. If you did not ask for it, ignore this message and your password stays as it is.',
      tr: 'Merhaba {0},\n\nSro Market hesabının şifresini değiştirmek istendi. Değişikliği yapmak için bu bağlantıyı aç:\n{1}\n\nBağlantı bir saat geçerlidir. Bunu sen istemediysen mesajı yok say, şifren olduğu gibi kalır.' },
  'أهلاً {0},\n\nوصلنا طلب إنك نسيت باسورد حسابك في Sro Market. افتح اللينك ده وحط باسورد جديد:\n{1}\n\nاللينك صالح ساعة واحدة، وكل الجلسات القديمة هتتقفل بعد ما تحط الباسورد. لو مش انت اللي طلبته، اتجاهل الرسالة وباسوردك هيفضل زي ما هو.':
    { en: 'Hi {0},\n\nWe received a request that you forgot your Sro Market password. Open this link and set a new password:\n{1}\n\nThe link is valid for one hour, and all old sessions close once you set the password. If you did not ask for it, ignore this message and your password stays as it is.',
      tr: 'Merhaba {0},\n\nSro Market şifreni unuttuğun bildirildi. Bu bağlantıyı aç ve yeni bir şifre belirle:\n{1}\n\nBağlantı bir saat geçerlidir ve şifreyi belirlediğinde tüm eski oturumlar kapanır. Bunu sen istemediysen mesajı yok say, şifren olduğu gibi kalır.' },
  'طلب جديد على إعلانك — {0}': { en: 'New request on your listing — {0}', tr: 'İlanında yeni talep — {0}' },
  'أوردرك {0} اتفتح': { en: 'Your order {0} is open', tr: '{0} numaralı siparişin açıldı' },
  'نزاع مفتوح على أوردر {0}': { en: 'Dispute opened on order {0}', tr: '{0} numaralı siparişte itiraz açıldı' },
  'نزاع أوردر {0} اتحل': { en: 'Dispute on order {0} resolved', tr: '{0} numaralı siparişteki itiraz çözüldü' },
  'أوردر {0}: {1}': { en: 'Order {0}: {1}', tr: 'Sipariş {0}: {1}' },
};

const LANGS = ['ar', 'en', 'tr'];
function normLang(value) {
  const v = String(value || '').toLowerCase().slice(0, 2);
  return LANGS.includes(v) ? v : 'ar';
}

// بيبني النص بلغة الطلب. لو مفيش ترجمة بيرجّع العربي زي ما هو — عمره ما يطلّع نص مخلوط.
function say(lang, template, params) {
  const l = normLang(lang);
  if (l === 'ar') return fill(template, params);
  const entry = T[template];
  if (!entry || !entry[l]) return units(fill(template, params), l);
  return units(fill(entry[l], params), l);
}

// القيم اللي جوه الرسالة (كمية، فلوس) بتيجي من دوال بتكتب وحدات عربية، فبنترجم الوحدات بس.
function units(text, lang) {
  if (lang !== 'en' && lang !== 'tr') return text;
  const silk = lang === 'tr' ? 'ipek' : 'silk';
  return String(text)
    .replace(/سلك/g, silk)
    .replace(/جولد/g, 'gold')
    .replace(/ج\.م/g, 'EGP')
    .replace(/دولار/g, 'USD');
}

function fill(template, params) {
  const list = Array.isArray(params) ? params : (params == null ? [] : [params]);
  return String(template).replace(/\{(\d+)\}/g, (m, i) => (list[Number(i)] == null ? m : String(list[Number(i)])));
}

module.exports = { say, normLang, has: (tpl) => !!T[tpl], T };
