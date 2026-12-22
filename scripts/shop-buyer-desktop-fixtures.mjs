import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE);
const address = new URL(process.env.SHOP_FIXTURE_ORIGIN ?? "http://127.0.0.1:5561");
assert.ok(address.protocol === "http:" && ["127.0.0.1", "localhost"].includes(address.hostname)
   && address.pathname === "/" && !address.search && !address.hash && !address.username && !address.password,
   "desktop fixtures must run only on an isolated loopback HTTP server");
const origin = address.origin;
const out = process.env.SHOP_FIXTURE_OUTPUT ?? "/tmp/shop-buyer-desktop-fixtures";
mkdirSync(out,{recursive:true});
const today="2026-12-21T02:00:00.000Z", expires="2026-12-23T00:00:00.000Z", slug="hsk-writing-set";
const id=(prefix,c)=>prefix+"_"+c.repeat(22);
const sv=(n)=>id("sku",n),pv=(n)=>id("prd",n),media=(n)=>id("med",n);
const productTitles=[["Дафтари машқи хат","Прописи для иероглифов"],["Карточкаҳои луғат","Карточки слов"],["Китоби HSK 3","Учебник HSK 3"],["Маҷмӯаи омӯзиш","Учебный набор"]];
const categories=[["writing","Хат","Прописи"],["memorization","Ҳифз","Карточки"],["books","Китобҳо","Книги"],["sets","Маҷмӯаҳо","Наборы"]].map(([slug,label_tj,label_ru],i)=>({slug,label_tj,label_ru,sort_order:i}));
const market={currency:"TJS",delivery_country:"TJ",public_browse:true};
const link="https://laklak.example/item/fixture";
const makeOffer=(channel,index)=>({
 channel,sold_by:channel==="laklak"?"laklak":"hsk_ai_shop",price_tjs_minor:channel==="laklak"?3900+index*1000:2800+index*1000,
 price_preliminary:channel==="china",availability:"in_stock",available_qty:6,observed_at:today,stale_after:expires,
 eta_min_days:channel==="laklak"?null:25,eta_max_days:channel==="laklak"?null:35,fresh:true,
 action:channel==="laklak"?{kind:"link_out",url:link}:{kind:"preorder"}
});
const img=(c)=>"/api/v1/catalog/media/"+media(c)+".webp";
const cards=productTitles.map(([title_tj,title_ru],n)=>({
 product_id:pv(String(n)),sku_id:sv(String(n)),slug:n?slug+"-"+n:slug,title_tj,title_ru,categories:[categories[n].slug],
 image_url:img(String(n)),image_alt_tj:title_tj,image_alt_ru:title_ru,...makeOffer("laklak",n)
}));
const products={
 generated_at:today,market,product_id:cards[0].product_id,slug,title_tj:cards[0].title_tj,title_ru:cards[0].title_ru,
 description_tj:"Дафтари машқ барои омӯзиши иероглифҳо.",description_ru:"Тетрадь для тренировки иероглифов.",
 categories:["writing"],similar_items:cards.slice(1), skus:[0,1].map(n=>({
  sku_id:sv(String(n)),pack_qty:1,attributes:{color:n?"Сиёҳ":"Кабуд"},route_reason:null,primary:"laklak",
  media:[String(n),"6"].map((c, i)=>({id:media(c),url:img(c),alt_tj:"Дафтари машқи хат",alt_ru:"Учебная тетрадь",width:800,height:800,sort_order:i})),
  offers:["laklak","china"].map((ch,i)=>({offer_id:id("ofr",String(i+n*2)),...makeOffer(ch,n)}))
 }))
};
const expiryOnly=process.env.SHOP_PRODUCT_EXPIRY_ONLY==="1", expiryResults=[];
const cardExpiryOnly=process.env.SHOP_CARD_EXPIRY_ONLY==="1", cardExpiryResults=[];
const labels=[], imageUrls=["#dab8aa","#d8c69a","#bbc7b7","#bed4d8"];
const svg=(url)=>{
 const c=imageUrls[Number(basename(url).slice(4,5))%imageUrls.length]??imageUrls[0];
 return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800"><rect width="800" height="800" fill="${c}"/><rect x="235" y="130" width="330" height="540" rx="26" fill="#fcf5e7" stroke="#584131" stroke-width="8"/><path d="M280 250h230M280 320h230M280 390h230M280 460h230M280 530h230" stroke="#b48b6a" stroke-width="6"/><path d="M240 180v450" stroke="#a63b34" stroke-width="15"/></svg>`;
};
const bounds=el=>el.boundingBox();
for (const spec of (process.env.SHOP_CHROMIUM_ONLY?[["chromium",chromium]]:[["chromium",chromium],["webkit",webkit]])) {
 const [engine,launcher]=spec;
 const browser=await launcher.launch({headless:true,...(engine==="chromium"&&process.env.SHOP_CHROMIUM_BINARY?{executablePath:process.env.SHOP_CHROMIUM_BINARY}:engine==="webkit"&&process.env.SHOP_FIXTURE_WEBKIT_BIN?{executablePath:process.env.SHOP_FIXTURE_WEBKIT_BIN}:{})});
 try {
  for(const [width,lang] of [[1440,"tj"],[1280,"ru"],[390,"tj"]]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:"block",reducedMotion:"reduce",deviceScaleFactor:1});
   const errs=[]; page.on("pageerror", e=>errs.push(e.message)); page.setDefaultTimeout(9000);
   const get=(id)=>page.getByTestId(id);
   const capture=async (id)=>{
     await page.evaluate(async()=>{await globalThis.document.fonts.ready;await Promise.all([...globalThis.document.images]
       .filter((image)=>image.loading!=="lazy" || image.getBoundingClientRect().top<globalThis.innerHeight)
       .map((image)=>image.decode().catch(()=>{})));});
     return page.screenshot({path:join(out,`${engine}-${width}-${lang}-${id}.png`),animations:"disabled",fullPage:true});
   };
   const p=(route)=>origin+(lang==="ru"?"/ru":"")+route;
   const ref="HSK-FIXTURE-0001", item="Fixture workbook", customer="Fixture Recipient";
   const expiry="2090-12-23T00:00:00.000Z", acceptedCase="cs_fixture_verified", pendingCase="cs_fixture_pending";
   const inboxId="inb_fixture_order", setup={order_revision:2,quote_revision:2,policy_version:1,seller_legal_name:"Fixture Seller",
     terms_tj:"Шартҳои санҷиш",terms_ru:"Условия проверки",delivery_locality_id:"locality-fixture",locality_tj:"Душанбе",locality_ru:"Душанбе",
     pickup_point_name:"Fixture Warehouse",pickup_point_address:"Synthetic Address",earliest_delivery_days:10,latest_delivery_days:20,
     delivery_deadline_at:expiry,supplier_unit_minor:500,supplier_original_minor:1000,supplier_currency:"CNY",supplier_tjs_minor:1400,supplier_fx_micros:1400000,
     freight_mode:"carrier_direct",freight_original_minor:150,freight_currency:"CNY",freight_tjs_minor:210,freight_fx_micros:1400000,
     recipients:[{id:"fixture-recipient",revision:1,name:customer,masked_phone:"+992 •• 42",is_default:true}]};
   let requested=[]; let state="bound", productResponse=products, detailReads=0;
   let cardObserved=today, cardExpires=expires, homeReads=0, searchReads=0, favoriteReads=0;
   const extraHomeDeadline=new Date(Date.parse(expires)+2000).toISOString();
   const currentCards=(home=false)=>cardExpiryOnly?cards.map((card,index)=>({...card,observed_at:cardObserved,
    stale_after:home&&index===1?extraHomeDeadline:cardExpires})):cards;
   const blockedExternal=[];
   await page.clock.install({time:new Date(today)});
   if(expiryOnly||cardExpiryOnly){
    // Context interception also applies to any attempted blank-tab link.
    await page.context().route("**/*",route=>{
     const u=new URL(route.request().url());
     if(u.origin===origin)return route.fallback();
     blockedExternal.push(u.href);return route.abort("blockedbyclient");
    });
   }
   const navigationStatus=async (headingLabel)=>{
     const head=page.getByRole("heading",{name:headingLabel,exact:true});
     const back=page.getByRole("button",{name:lang==="ru"?"Назад":"Бозгашт",exact:true});
     const [h,b]=await Promise.all([head.boundingBox(),back.boundingBox()]);
     assert.ok(h&&b&&h.x>=b.x+b.width-1&&Math.abs(h.y+h.height/2-b.y-b.height/2)<10,JSON.stringify({h,b}));
     if (width>=1024 && process.env.EXPECT_DESKTOP_FIX==="1") {
       assert.equal(await back.locator("span").filter({visible:true}).count(),1);
       assert.equal(await get("desktop-nav").isVisible(),true);
     }
   };
   await page.route("**/*",route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin!==origin) return route.abort("blockedbyclient");
    if(req.method()!=="GET"){requested.push(req.method());return route.abort("blockedbyclient");}
    if(!u.pathname.startsWith("/api/v1/"))return route.continue();
    const send=(json)=>route.fulfill({json});
    if(u.pathname.endsWith("/auth/session"))return send({authenticated:true,customer_id:"fixture-owner",status:"active",acknowledgements_accepted:true,expires_at:expiry});
    if(u.pathname.endsWith("/checkout")&&u.pathname.includes(ref))return send({public_ref:ref,item_label:item,quantity:2,
      ...(state==="bound"?{status:"review",quote_revision:2,agreement_configured:true,exact_total_minor:2900,currency:"TJS",deadline:expiry}:{status:"accepted"})});
    if(u.pathname.endsWith("/agreement"))return send({state:"available", ...setup});
    if(u.pathname.endsWith("/payment")&&u.pathname.includes(ref))return send(state==="payable"?
      {state:"payable",orderRef:ref,bankName:"Fixture Bank",recipientName:"Fixture Buyer Payee",accountOrCard:"SYNTHETIC-42",exactAmountTjsMinor:2900,
      currency:"TJS",expiresAt:expiry,receiving_version:2,can_submit_receipt:true}:{state:"review",can_submit_receipt:true});
    if(u.pathname.endsWith("/returns")){
      const history=u.searchParams.get("tab")==="history";
      return send({cases:[{case_ref:history?acceptedCase:pendingCase,order_ref:ref,quantity:1,title_tj:item,title_ru:item,reason:"other_lawful_remedy",
      status:history?"refunded":"verification_pending",updated_at:today,verified_refund_tjs_minor:history?2900:1300}],has_more:false});
    }
    if(u.pathname.endsWith("/addresses"))return send({default_locality:null,default_locality_unavailable:false,has_more:false,addresses:[{
      id:"fixture-address",label:"Fixture Apartment",recipient_name:customer,masked_phone:"+992 **** 42",is_default:true,street:null,
      locality:{id:"loc_fixture",label_tj:"Душанбе",label_ru:"Душанбе",available:true}}]});
    if(u.pathname.endsWith("/favorites")){
     favoriteReads++;
     return send({total:1,next:null,items:[{id:"fav_fixture",product:{slug,title_tj:item,title_ru:item},
      offers:[{channel:"laklak",price_minor:2900,valid_for_ms:cardExpiryOnly?5000:900000,image:{url:img("0"),alt_tj:item,alt_ru:item}}]}]});
    }
    if(u.pathname.endsWith("/inbox"))return send({items:[{id:inboxId,category:"orders",title_tj:item,title_ru:item,body_tj:"Санҷиш",body_ru:"Проверка",
      created_at:today,unread:true,destination:"/orders"}],unread_count:1,has_more:false,scope:"orders_only"});
    if(u.pathname.endsWith("/"+inboxId+"/destination"))return send({destination:"/orders"});
    if(u.pathname.endsWith("/orders/records"))return send({orders:[],has_more:false});
    if(u.pathname.endsWith("/payment-history"))return send({items:[],scope:"verified_shop_only",next:null});
    if(u.pathname.endsWith("/catalog/home")){
     homeReads++;
     const src=currentCards(true), cat=u.searchParams.get("category");const selected=cat?src.filter(x=>x.categories.includes(cat)):src;
     return route.fulfill({json:{generated_at:today,market,active_category:cat,categories,has_verified_laklak_stock:selected.length>0,laklak_items:selected,recommendations:[]}});
    }
    if(u.pathname.endsWith("/catalog/search")){
     const query=u.searchParams.get("q")??"", mode=u.searchParams.get("mode")??"laklak";
     const f={category:u.searchParams.get("category"),min_price_tjs:u.searchParams.has("min_price_tjs")?Number(u.searchParams.get("min_price_tjs")):null,max_price_tjs:null,in_stock_only:false,sort:u.searchParams.get("sort")??"relevance"};
     searchReads++;
     const selected=query==="testzero"?[]:currentCards().map((v,i)=>mode==="laklak"?v:{...v,...makeOffer("china",i)});
     return route.fulfill({json:{generated_at:today,mode,query,applied_filters:f,has_active_filters:Object.values(f).some(x=>x!==null&&x!==false&&x!=="relevance"),total_count:selected.length,outcome:selected.length?"results":"no_match",items:selected,similar_items:selected.length?[]:cards.slice(1)}});
    }
    if(u.pathname.endsWith("/catalog/products/"+slug)){detailReads++;return route.fulfill({json:productResponse});}
    if(u.pathname.includes("/catalog/media/"))return route.fulfill({body:svg(u.pathname),contentType:"image/svg+xml"});
    return route.fulfill({status:404,json:{error:{code:"not_found"}}});
   });
   if(cardExpiryOnly){
    const card=get(`product-card-${cards[0].product_id}`);
    const open=get(`product-open-${cards[0].product_id}`);
    const unavailable=lang==="ru"?"Нужна проверка":"Санҷиш лозим";
    const phase=async(surface,fn)=>{
     try{await fn();cardExpiryResults.push({engine,width,lang,surface,result:"PASS"});}
     catch(error){cardExpiryResults.push({engine,width,lang,surface,result:"FAIL",reason:error instanceof Error?error.message:String(error)});}
    };
    const before=async()=>{
     await card.waitFor(); assert.equal(await card.getAttribute("data-actionable"),"true");
     await card.getByText("39 TJS",{exact:true}).waitFor();
    };
    const expiresOnScreen=async()=>{
     const boundary=Date.parse(cardExpires);
     await page.clock.pauseAt(new Date(boundary-1000));
     await page.clock.runFor(999);
     assert.equal(await card.getAttribute("data-actionable"),"true");
     await page.clock.runFor(1);
     await page.waitForFunction(id=>globalThis.document.querySelector(`[data-testid="product-card-${id}"]`)?.getAttribute("data-actionable")==="false",cards[0].product_id,{timeout:2000});
     assert.equal(await card.getByText("39 TJS",{exact:true}).count(),0);
     assert.equal(await card.getByText(unavailable,{exact:true}).isVisible(),true);
     assert.equal(await open.getAttribute("href"),(lang==="ru"?"/ru":"")+"/p/"+slug,"browsing stale product details remains allowed");
    };
    await phase("home",async()=>{
     await page.goto(p("/"));
     await before();
     const observedReads=homeReads;
     const second=get(`product-card-${cards[1].product_id}`);
     await expiresOnScreen();
     assert.equal(await second.getAttribute("data-actionable"),"true","another still-verified card must stay usable");
     assert.equal(await get("home-no-verified-local-stock").isVisible(),false);
     // A delayed grid timer must also catch up on foreground return.
     await page.clock.setSystemTime(new Date(extraHomeDeadline));
     await page.evaluate(()=>globalThis.dispatchEvent(new globalThis.Event("focus")));
     await get("home-no-verified-local-stock").waitFor({timeout:2000});
     assert.equal(await second.getAttribute("data-actionable"),"false");
     assert.equal(await second.getByText("49 TJS",{exact:true}).count(),0);
     assert.equal(homeReads,observedReads,"aging public evidence does not request a duplicate home feed");
    });
    await phase("search",async()=>{
     cardObserved=expires;
     cardExpires=new Date(Date.parse(expires)+60_000).toISOString();
     await page.clock.resume();
     const term=lang==="ru"?"Прописи":"Дафтар";
     const input=get("home-search").getByRole("searchbox");
     await input.fill(term); await input.press("Enter");
     const search=get("search-screen");
     await search.waitFor();
     await before();
     const observedReads=searchReads;
     await expiresOnScreen();
     assert.equal(await search.getByRole("searchbox").inputValue(),term);
     assert.equal(searchReads,observedReads,"aging public evidence does not request duplicate search");
    });
    await phase("favorites-independent-control",async()=>{
     await page.clock.resume();
     await page.goto(p("/favorites"));
     const grid=get("favorites-grid");
     await grid.getByText("29 TJS",{exact:true}).waitFor();
     const observedReads=favoriteReads;
     await page.clock.fastForward(6000);
     await grid.getByText(unavailable,{exact:true}).waitFor({timeout:2000});
     assert.equal(await grid.getByText("29 TJS",{exact:true}).count(),0);
     assert.equal(await grid.getByText(item,{exact:true}).isVisible(),true,"the saved item remains in All");
     assert.equal(favoriteReads,observedReads);
    });
    assert.deepEqual(requested,[]); assert.deepEqual(blockedExternal,[]); assert.deepEqual(errs,[]);
    await page.close(); continue;
   }
   if(expiryOnly){
    try {
     // The selected local offer expires in this tab; independently offered
     // China remains available but must not be selected by expiry.
     productResponse={...products,skus:products.skus.map(sku=>({...sku,offers:sku.offers.map(offer=>
      offer.channel==="china"?{...offer,stale_after:expiry}:offer)}))};
     await page.goto(p("/p/"+slug),{waitUntil:"domcontentloaded"});
     const localAction=get("product-cta-laklak").filter({visible:true});
     const chinaAction=get("product-cta-china").filter({visible:true});
     const unavailable=get("product-cta-unavailable").filter({visible:true});
     const price=get("product-price");
     const available=get("product-availability");
     await localAction.waitFor();
     assert.equal(await localAction.getAttribute("href"),link);
     await page.clock.pauseAt(new Date(Date.parse(expires)-1000));
     await page.clock.runFor(999);
     assert.equal(await localAction.isVisible(),true,"the exact verified link should still be ready one millisecond before expiry");
     assert.equal(await price.isVisible(),true);
     const currentReadCount=detailReads;
     await page.clock.runFor(1);
     await unavailable.waitFor({timeout:2000});
     assert.equal(await unavailable.isDisabled(),true);
     assert.equal(await localAction.count(),0);
     assert.equal(await price.count(),0);
     assert.equal(await chinaAction.count(),0,"stale stock is not zero and must not reroute automatically");
     assert.equal(await available.textContent(),lang==="ru"?"Наличие не подтверждено":"Мавҷудият тасдиқ нашудааст");
     assert.equal(await get("product-last-observed").getAttribute("datetime"),today);
     assert.equal(detailReads,currentReadCount,"the open view should age its existing evidence without duplicate requests");
     await get("product-channel-switcher").getByRole("button",{name:/Чин|Кита/}).click();
     await chinaAction.waitFor();
     assert.equal(await localAction.count(),0);

     // A genuine fresh ready response can restore the normal LakLak CTA.
     const replenish=async (observed, until)=>{
      productResponse={...productResponse,skus:productResponse.skus.map(sku=>({...sku,offers:sku.offers.map(offer=>
       offer.channel==="laklak"?{...offer,observed_at:observed,stale_after:until}:offer)}))};
      await page.reload({waitUntil:"domcontentloaded"});
      await localAction.waitFor();
      assert.equal(await localAction.getAttribute("href"),link);
      assert.equal(await price.isVisible(),true);
      assert.equal(await get("product-last-observed").count(),0);
     };
     const renewedUntil=new Date(Date.parse(expires)+60_000).toISOString();
     await replenish(expires,renewedUntil);
     // Changing system time does not run scheduled JS timers. The normal click
     // still has to check the deadline before a new tab can be followed.
     await page.clock.setSystemTime(new Date(renewedUntil));
     assert.equal(await localAction.isVisible(),true,"fixture did not leave a rendered link awaiting its delayed timer");
     const accepted=await localAction.evaluate(link=>["click","auxclick"].map((kind,index)=>
      link.dispatchEvent(new globalThis.MouseEvent(kind,{bubbles:true,cancelable:true,button:index}))));
     assert.deepEqual(accepted,[false,false],"expired link must cancel ordinary and auxiliary navigation before its timer runs");
     await unavailable.waitFor({timeout:2000});
     const lastUntil=new Date(Date.parse(renewedUntil)+60_000).toISOString();
     await replenish(renewedUntil,lastUntil);
     await page.clock.setSystemTime(new Date(lastUntil));
     await page.evaluate(()=>globalThis.dispatchEvent(new globalThis.Event("focus")));
     await unavailable.waitFor({timeout:2000});
     assert.deepEqual(requested,[]);
     assert.deepEqual(blockedExternal,[]);
     assert.deepEqual(errs,[]);
     expiryResults.push({engine,width,lang,result:"PASS"});
    } catch(error) {
     expiryResults.push({engine,width,lang,result:"FAIL",reason:error instanceof Error?error.message:String(error)});
    } finally { await page.close(); }
    continue;
   }
   await page.goto(p("/"),{waitUntil:"domcontentloaded"});
   await get("home-screen").waitFor();
   await get("product-open-"+cards[0].product_id).waitFor();
   const home=await bounds(get("home-search")); await capture("C01.1");
   assert.equal(await get("desktop-nav").isVisible(),width>=1024);
   const homeSearch=get("home-search").getByRole("searchbox");
   await homeSearch.fill(lang==="ru"?"Прописи":"Дафтар");
   await homeSearch.press("Enter");
   await get("search-screen").waitFor();
   await get("product-open-"+cards[0].product_id).waitFor();
   const search=await bounds(page.locator("main"));
   await capture("C02.1");
   await get("search-filter-button").click();
   await get("filter-sheet").waitFor();
   const filter=await bounds(get("filter-sheet"));
   await capture("C02.2");
   await page.keyboard.press("Escape"); await get("filter-sheet").waitFor({state:"hidden"});
   await get("product-open-"+cards[0].product_id).click();await get("product-detail-screen").waitFor();
   const product=await bounds(get("product-gallery-trigger"));
   await capture("C03.1");
   const productLink=get("product-cta-laklak").filter({visible:true});
   assert.equal(await productLink.getAttribute("href"),link);
   await get("product-gallery-trigger").click();
   await page.getByRole("dialog").waitFor();await capture("C03.2");
   await page.keyboard.press("Escape");await page.getByRole("dialog").waitFor({state:"hidden"});
   await get("product-channel-switcher").getByRole("button",{name:/Чин|Кита/}).click();
   await get("product-cta-china").filter({visible:true}).click();
   await get("variant-sheet").waitFor();
   const variant=await bounds(get("variant-sheet"));await capture("C04.1");
   await get("variant-attr-color-Сиёҳ").click();
   assert.match(await get("variant-sheet-unit-price").textContent(),/38\s*TJS/);
   await get("variant-sheet-continue").waitFor();
   assert.equal(await get("variant-sheet-continue").isEnabled(),true);
   await get("variant-sheet-close").click();
   await get("product-cta-china").filter({visible:true}).click();
   assert.equal(await get("variant-attr-color-Сиёҳ").getAttribute("aria-pressed"),"true");
   await get("variant-sheet-close").click();
   assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth>globalThis.innerWidth),false);
   assert.deepEqual(errs,[]);
   if(process.env.EXPECT_DESKTOP_FIX==="1"&&width>=1024){
    const x=width===1440?96:64;
    assert.ok(Math.abs(home.x-x)<=1);assert.ok(Math.abs(search.x-x)<=1);
    assert.ok(Math.abs(filter.width-444)<=1);assert.ok(Math.abs(filter.x-(width-x-444))<=1);
    assert.ok(Math.abs(product.width/product.height-620/442)<0.035);
    assert.ok(variant.width>width*.75);
   }
   await page.goto(p("/order"));
   const orderHero=await bounds(get("order-custom-cta-card"));
   if (width>=1024 && process.env.EXPECT_DESKTOP_FIX==="1") assert.equal(Math.round(orderHero.width),width===1440?1248:1152);
   await capture("C04.2");
   await page.goto(p("/orders/"+ref+"/checkout")); await get("bound-quote-agreement").waitFor();
   const accept=get("bound-quote-agreement").getByRole("button",{name:lang==="ru"?"Принять и продолжить":"Қабул кардан ва идома додан"});
   const consent=get("bound-quote-agreement").getByRole("checkbox");
   assert.equal(await accept.isEnabled(),false);
   await get("bound-quote-agreement").getByRole("combobox").selectOption("fixture-recipient"); await consent.check();
   assert.equal(await accept.isEnabled(),true);
   if(width>=1024&&process.env.EXPECT_DESKTOP_FIX==="1"){
     const [a,b]=await Promise.all([get("bound-quote-agreement").getByRole("combobox").boundingBox(),get("bound-quote-cost-basis").boundingBox()]);
     assert.ok(a&&b&&a.x+a.width<b.x);
   }
   await capture("C06.1-bound");
   state="payable"; await page.reload(); await page.getByText(/SYNTHETIC-42/).waitFor();
   await capture("C07.1-authorized");
   state="pending"; await page.reload(); await page.locator('[data-c07-receipt-status="pending_review"]').waitFor();
   assert.equal(await page.locator("[data-c07-account]").count(),0); await capture("C07.3-redacted");
   await page.goto(p("/returns")); const pending=get("shop-return-history").locator("article").filter({hasText:pendingCase});
   await pending.waitFor(); assert.equal(await pending.getByText(/13.?00.?TJS/).count(),0);
   if(process.env.EXPECT_DESKTOP_FIX==="1"){
     assert.equal(await get("shop-return-history").getByRole("columnheader").count(),4);
     const [requestCell, productCell, statusCell, amountCell] = await pending.getByRole("cell").allTextContents();
     assert.equal(await pending.getByRole("cell").count(),4);
     assert.ok(requestCell.includes(pendingCase),requestCell);
     assert.ok(productCell.includes(item),productCell);
     assert.equal(statusCell,lang==="ru"?"Возврат проверяется":"Баргардонии маблағ дар санҷиш");
     if(width>=1024)assert.ok(amountCell.includes("—"),amountCell);
     const ax = await get("shop-return-history").getByRole("table").ariaSnapshot();
     assert.ok(ax.indexOf(pendingCase) < ax.indexOf(item) && ax.indexOf(item) < ax.indexOf(statusCell),ax);
     writeFileSync(join(out,`${engine}-${width}-${lang}-C10-accessibility.txt`), ax);
   }
   await capture("C10.1");
   await page.getByRole("button",{name:lang==="ru"?"История":"Таърих",exact:true}).click();
   const confirmed=get("shop-return-history").locator("article").filter({hasText:acceptedCase});
   await confirmed.getByText(/29\s*TJS/).waitFor(); await capture("C10.2");
   await confirmed.getByRole("button",{name:lang==="ru"?"Детали возврата":"Тафсилоти баргардонӣ",exact:true}).focus();
   await page.keyboard.press("Enter"); await get("shop-return-detail").waitFor();
   await capture("C10.4");
   if(width>=1024&&process.env.EXPECT_DESKTOP_FIX==="1")await navigationStatus((lang==="ru"?"Запрос ":"Дархости ")+acceptedCase);
   await page.getByRole("button",{name:lang==="ru"?"Назад":"Бозгашт",exact:true}).click();
   await page.waitForFunction(()=>globalThis.document.activeElement?.tagName==="H1");
   await page.goto(p("/favorites")); await get("favorites-grid").getByText(item,{exact:true}).waitFor();
   await capture("C12.1");
   await page.goto(p("/addresses")); await get("address-book-list").getByText("Fixture Apartment",{exact:true}).waitFor();
   await capture("C13.1");
   await get("address-book-list").getByRole("button",{name:lang==="ru"?"Открыть":"Дидан",exact:true}).click();
   await get("address-preview").getByText("+992 **** 42",{exact:true}).waitFor();
   assert.equal(await page.locator("#address-save").isDisabled(),true);
   await capture("C13.2");
   await page.goto(p("/notifications")); await page.locator('[data-inbox-view="ready"]').waitFor();
   assert.equal(await page.getByRole("button",{name:lang==="ru"?"Предложения":"Пешниҳодҳо",exact:true}).count(),0);
   assert.equal(await page.locator('button[aria-describedby="inbox-mark-gate"]').isDisabled(),true);
   await capture("C14.4"); await page.getByRole("button",{name:new RegExp(item)}).click();
   await page.waitForURL("**/orders");
   await get("customer-order-records").waitFor({state:"hidden"});
   await page.waitForLoadState("networkidle");
   await page.goto(p("/payments")); await page.getByRole("heading",{name:lang==="ru"?"Платежи":"Пардохтҳо",exact:true}).waitFor();
   await navigationStatus(lang==="ru"?"Платежи":"Пардохтҳо");
   await capture("C15.1");
   assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth>globalThis.innerWidth),false);
   assert.deepEqual(requested,[]); assert.deepEqual(errs,[]);
   labels.push({engine,width,lang,home,search,filter,product,variant,orderHero});
   await page.close();
  }
 } finally {await browser.close();}
}
if(expiryOnly){
 for(const row of expiryResults)console.log(JSON.stringify(row));
 assert.ok(expiryResults.length>0,"no C03.1 expiry fixture ran");
 if(expiryResults.some(row=>row.result==="FAIL"))process.exitCode=1;
} else if(cardExpiryOnly) {
 for(const row of cardExpiryResults)console.log(JSON.stringify(row));
 assert.ok(cardExpiryResults.length>0,"no catalog-card expiry fixture ran");
 if(cardExpiryResults.some(row=>row.result==="FAIL"))process.exitCode=1;
} else {
 writeFileSync(join(out,"geometry.json"),JSON.stringify(labels,null,2));
 console.log(JSON.stringify(labels));
}
