(function () {
  'use strict';

  var cfg = window.FLAME_CHICK_CONFIG || {};
  var state = {
    accessToken: null,
    refreshToken: null,
    expiresAt: 0,
    draftRevision: null,
    categories: [],
    subcategories: [],
    products: [],
    modifiers: [],
    collections: [],
    deals: [],
    schedules: [],
    drinkOptions: [],
    activeTab: 'products',
    categoryFilter: 'all',
    search: '',
    loading: false,
    loaded: false
  };
  var byId = function (id) { return document.getElementById(id); };
  var ui = {
    loginPanel: byId('login-panel'),
    loginForm: byId('login-form'),
    loginEmail: byId('login-email'),
    loginPassword: byId('login-password'),
    loginMessage: byId('login-message'),
    loginButton: byId('login-button'),
    previewPanel: byId('preview-panel'),
    connectionPill: byId('connection-pill'),
    connectionMessage: byId('connection-message'),
    revisionPill: byId('revision-pill'),
    refreshButton: byId('refresh-draft'),
    signOutButton: byId('sign-out'),
    search: byId('catalog-search'),
    tabs: Array.prototype.slice.call(document.querySelectorAll('[data-tab]')),
    productSection: byId('products-section'),
    categorySection: byId('categories-section'),
    dealSection: byId('deals-section'),
    categoryNav: byId('product-category-nav'),
    productList: byId('product-list'),
    categoryList: byId('category-list'),
    dealList: byId('deal-list'),
    productsEmpty: byId('products-empty'),
    categoriesEmpty: byId('categories-empty'),
    dealsEmpty: byId('deals-empty'),
    sectionKicker: byId('section-kicker'),
    sectionHeading: byId('section-heading'),
    sectionDescription: byId('section-description'),
    dialog: byId('detail-dialog'),
    dialogKicker: byId('detail-kicker'),
    dialogTitle: byId('detail-title'),
    dialogBody: byId('detail-body')
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];
    });
  }
  function text(value) { return String(value == null ? '' : value); }
  function money(value) {
    var number = Number(value);
    if (!Number.isFinite(number)) return 'Price not set';
    try { return new Intl.NumberFormat('en-PK',{style:'currency',currency:'PKR',maximumFractionDigits:2}).format(number); }
    catch (_) { return 'PKR ' + number.toFixed(2); }
  }
  function imageUrl(path) {
    if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('..') || /[?#]/.test(path)) return null;
    var supabase = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
    var base = String(cfg.imagesBaseUrl || '').replace(/\/+$/, '');
    var expected = supabase + '/storage/v1/object/public/flame-chick-media';
    if (!/^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(supabase) || base !== expected) return null;
    return base + '/' + path.split('/').map(encodeURIComponent).join('/');
  }
  function setConnection(status, message) {
    ui.connectionPill.className = 'status-pill ' + status;
    ui.connectionPill.textContent = status === 'ready' ? 'Draft loaded'
      : status === 'loading' ? 'Loading draft'
      : status === 'error' ? 'Unavailable' : 'Not loaded';
    ui.connectionMessage.textContent = message || '';
  }
  function showLogin(message) {
    ui.loginPanel.hidden = false;
    ui.previewPanel.hidden = true;
    ui.loginMessage.textContent = message || '';
    ui.loginPassword.value = '';
    ui.loginEmail.focus();
  }
  function showPreview() {
    ui.loginPanel.hidden = true;
    ui.previewPanel.hidden = false;
  }

  async function requestJson(url, options) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 15000) : null;
    try {
      var init = Object.assign({ cache: 'no-store', redirect: 'error' }, options || {});
      if (controller) init.signal = controller.signal;
      var response = await fetch(url, init);
      var raw = await response.text();
      if (raw.length > 350000) throw new Error('The preview response was larger than the allowed size.');
      var data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch (_) { throw new Error('The server returned an unreadable response.'); }
      if (!response.ok) {
        var message = data.msg || data.message || data.error_description ||
          (data.error && data.error.message) || ('Request failed (' + response.status + ').');
        var error = new Error(String(message));
        error.status = response.status;
        throw error;
      }
      return data;
    } finally { if (timer) clearTimeout(timer); }
  }

  async function signIn(email, password) {
    if (!cfg.supabaseUrl || !cfg.publishableKey) throw new Error('Website authentication is not configured.');
    var data = await requestJson(cfg.supabaseUrl.replace(/\/+$/, '') + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: cfg.publishableKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    });
    if (!data || typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string') {
      throw new Error('Sign-in did not return a valid staff session.');
    }
    state.accessToken = data.access_token;
    state.refreshToken = data.refresh_token;
    state.expiresAt = Date.now() + Math.max(0, Number(data.expires_in) || 3600) * 1000;
  }

  async function refreshSession() {
    if (!state.refreshToken) throw new Error('Your session has expired. Sign in again.');
    var data = await requestJson(cfg.supabaseUrl.replace(/\/+$/, '') + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: cfg.publishableKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh_token: state.refreshToken })
    });
    if (!data || typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string') {
      throw new Error('The staff session could not be refreshed. Sign in again.');
    }
    state.accessToken = data.access_token;
    state.refreshToken = data.refresh_token;
    state.expiresAt = Date.now() + Math.max(0, Number(data.expires_in) || 3600) * 1000;
  }

  var PREVIEW_RESOURCES = Object.freeze({
    catalog_categories_list: 'categories',
    catalog_subcategories_list: 'subcategories',
    catalog_products_list: 'products',
    catalog_modifier_groups_list: 'modifier_groups',
    catalog_deal_collections_list: 'deal_collections',
    catalog_schedule_sets_list: 'schedule_sets',
    catalog_drink_options_list: 'drink_options',
    catalog_deals_list: 'deals',
    catalog_modifier_assignments_read: 'product_modifiers',
    catalog_product_branch_availability_read: 'product_branch_availability',
    catalog_product_schedule_assignment_read: 'product_schedule_assignments',
    catalog_schedule_detail_read: 'schedule_detail',
    catalog_deal_detail_read: 'deal_detail'
  });

  async function staffAction(action, fields) {
    if (!state.accessToken) throw new Error('Sign in as an authorized Admin or Owner first.');
    if (Date.now() >= state.expiresAt - 60000) await refreshSession();
    var url = cfg.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/flame-chick-staff-admin';
    var resource = PREVIEW_RESOURCES[action];
    if (!resource) throw new Error('This catalog read is not available in the Website preview.');
    var body = Object.assign({ action: 'catalog_preview', resource: resource }, fields || {});
    var data;
    try {
      data = await requestJson(url, {
        method: 'POST',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: 'Bearer ' + state.accessToken,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(body)
      });
    } catch (error) {
      if (error.status === 401 && state.refreshToken) {
        await refreshSession();
        data = await requestJson(url, {
          method: 'POST',
          headers: {
            apikey: cfg.publishableKey,
            Authorization: 'Bearer ' + state.accessToken,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify(body)
        });
      } else throw error;
    }
    if (!data || data.ok !== true || !data.result || typeof data.result !== 'object') {
      var message = data && data.error && data.error.message || 'The Admin draft read was rejected.';
      throw new Error(message);
    }
    if (data.result.ok === false) {
      throw new Error(data.result.error && data.result.error.message || 'The Admin draft read was rejected.');
    }
    return data.result;
  }

  async function readAllPages(action, fields, pageSize, expectedRevision) {
    var items = [], afterId = null, revision = expectedRevision == null ? null : expectedRevision, pages = 0;
    do {
      var args = Object.assign({}, fields || {}, { limit: pageSize });
      if (afterId) args.after_id = afterId;
      var result = await staffAction(action, args);
      if (!Array.isArray(result.items) || !Number.isSafeInteger(result.draft_revision) || result.draft_revision < 0) {
        throw new Error('The Admin returned an invalid ' + action + ' page.');
      }
      if (revision === null) revision = result.draft_revision;
      if (result.draft_revision !== revision) throw new Error('The Admin draft changed while it was loading. Refresh to read one consistent revision.');
      items.push.apply(items, result.items);
      if (items.length > 1200) throw new Error('The draft is larger than this preview currently allows.');
      afterId = result.has_more === true ? result.next_cursor : null;
      if (result.has_more === true && typeof afterId !== 'string') throw new Error('The Admin returned an invalid pagination cursor.');
      pages += 1;
      if (pages > 30) throw new Error('The draft returned too many pages.');
    } while (afterId);
    return { items: items, revision: revision };
  }

  async function loadDraft() {
    if (state.loading) return;
    state.loading = true;
    ui.refreshButton.disabled = true;
    setConnection('loading', 'Reading the current unpublished catalog through authenticated Admin commands…');
    try {
      var first = await Promise.all([
        readAllPages('catalog_categories_list', {}, 100, null),
        readAllPages('catalog_subcategories_list', {}, 100, null),
        readAllPages('catalog_products_list', {}, 50, null),
        readAllPages('catalog_modifier_groups_list', {}, 50, null),
        readAllPages('catalog_deal_collections_list', {}, 50, null),
        readAllPages('catalog_schedule_sets_list', {}, 50, null),
        readAllPages('catalog_drink_options_list', {}, 50, null)
      ]);
      var revision = first[0].revision;
      if (!Number.isSafeInteger(revision) || revision < 0 ||
          first.some(function (r) { return r.revision !== revision; })) {
        throw new Error('The Admin draft changed during loading. Press Refresh draft to load one consistent revision.');
      }
      var collections = first[4].items;
      var dealPages = await Promise.all(collections.map(function (collection) {
        return readAllPages('catalog_deals_list', { collection_id: collection.id }, 50, revision);
      }));
      if (dealPages.some(function (r) { return r.revision !== revision; })) {
        throw new Error('Deal records changed while the draft was loading. Refresh to retry.');
      }
      state.categories = first[0].items;
      state.subcategories = first[1].items;
      state.products = first[2].items;
      state.modifiers = first[3].items;
      state.collections = collections;
      state.schedules = first[5].items;
      state.drinkOptions = first[6].items;
      state.deals = [];
      collections.forEach(function (collection, index) {
        dealPages[index].items.forEach(function (deal) { state.deals.push(Object.assign({ collection_name: collection.name_en, collection_active: collection.is_active }, deal)); });
      });
      state.draftRevision = revision;
      state.loaded = true;
      byId('revision-pill').textContent = 'Draft revision ' + revision;
      setConnection('ready', 'Loaded ' + state.products.length + ' products, ' + state.categories.filter(function (c) { return c.category_kind === 'menu'; }).length + ' menu categories and ' + state.deals.length + ' deals from the Admin draft.');
      render();
    } catch (error) {
      setConnection('error', error && error.message || 'The Admin draft could not be loaded.');
      state.loaded = false;
    } finally {
      state.loading = false;
      ui.refreshButton.disabled = false;
    }
  }

  function priceVariants(product) {
    return (product.variants || []).filter(function (v) { return v.is_standalone_sellable !== false; });
  }
  function categoryName(id) {
    var category = state.categories.find(function (item) { return item.id === id; });
    return category ? category.name_en : 'Unassigned category';
  }
  function subcategoryName(id) {
    var item = state.subcategories.find(function (x) { return x.id === id; });
    return item ? item.name_en : '';
  }
  function drinkOption(variantId) {
    return state.drinkOptions.find(function (item) { return item.product_variant_id === variantId && item.is_active === true; }) || null;
  }
  function productMatches(product) {
    if (state.categoryFilter !== 'all' && product.category_id !== state.categoryFilter) return false;
    var query = state.search.toLowerCase();
    return !query || [product.name_en,product.name_ur,product.description_en,product.description_ur]
      .some(function (v) { return String(v || '').toLowerCase().includes(query); });
  }
  function render() {
    if (!state.loaded) return;
    var menuCategories = state.categories.filter(function (c) { return c.category_kind === 'menu'; })
      .sort(function (a,b) { return Number(a.sort_order)-Number(b.sort_order); });
    ui.categoryNav.replaceChildren();
    var all = document.createElement('button');
    all.className = 'chip' + (state.categoryFilter === 'all' ? ' active' : '');
    all.textContent = 'All categories';
    all.addEventListener('click', function () { state.categoryFilter = 'all'; render(); });
    ui.categoryNav.appendChild(all);
    menuCategories.forEach(function (c) {
      var button = document.createElement('button');
      button.className = 'chip' + (state.categoryFilter === c.id ? ' active' : '');
      button.textContent = c.name_en;
      button.addEventListener('click', function () { state.categoryFilter = c.id; render(); });
      ui.categoryNav.appendChild(button);
    });

    var shownProducts = state.products.filter(productMatches)
      .sort(function (a,b) { return Number(a.sort_order)-Number(b.sort_order) || String(a.id).localeCompare(String(b.id)); });
    ui.productList.replaceChildren();
    shownProducts.forEach(function (product) {
      var card = document.createElement('article'); card.className = 'product-card';
      var image = imageUrl(product.image_current_path);
      if (image) {
        var img = document.createElement('img'); img.className = 'product-image'; img.src = image;
        img.alt = product.name_en || 'Menu item'; img.loading = 'lazy'; card.appendChild(img);
      } else {
        var placeholder = document.createElement('div'); placeholder.className = 'image-placeholder'; placeholder.textContent = '✦'; card.appendChild(placeholder);
      }
      var info = document.createElement('div'); info.className = 'product-info';
      var head = document.createElement('div'); head.className = 'card-head';
      var title = document.createElement('h3'); title.textContent = product.name_en || 'Untitled product'; head.appendChild(title);
      var kind = document.createElement('span'); kind.className = 'meta'; kind.textContent = String(product.product_kind || 'STANDARD').replaceAll('_',' '); head.appendChild(kind);
      info.appendChild(head);
      if (product.name_ur) { var ur = document.createElement('div'); ur.className='urdu'; ur.textContent=product.name_ur; info.appendChild(ur); }
      var category = document.createElement('span'); category.className = 'meta'; category.textContent = categoryName(product.category_id) + (subcategoryName(product.subcategory_id) ? ' · ' + subcategoryName(product.subcategory_id) : ''); info.appendChild(category);
      if (product.description_en) { var desc=document.createElement('p');desc.className='description';desc.textContent=product.description_en;info.appendChild(desc); }
      if (product.description_ur) { var descUr=document.createElement('p');descUr.className='urdu';descUr.textContent=product.description_ur;info.appendChild(descUr); }
      var statuses=document.createElement('div');statuses.className='meta-row';
      var active=document.createElement('span');active.className='meta '+(product.is_active?'active':'off');active.textContent=product.is_active?'Active':'Archived';statuses.appendChild(active);
      var available=document.createElement('span');available.className='meta '+(product.is_available?'active':'off');available.textContent=product.is_available?'Available':'Unavailable';statuses.appendChild(available);
      info.appendChild(statuses);
      var prices=document.createElement('div');prices.className='variant-preview';
      priceVariants(product).forEach(function (variant) {
        var option=document.createElement('span');option.className='variant-chip';
        var drink=drinkOption(variant.id);
        var label=drink?drink.display_name:variant.size_label;
        if (drink && Number.isFinite(Number(drink.volume_ml))) label += ' · ' + Number(drink.volume_ml).toLocaleString('en-PK') + ' ml';
        option.textContent=label + ' · ' + money(variant.price);
        prices.appendChild(option);
      });
      if (!prices.childElementCount) { var none=document.createElement('span');none.className='meta off';none.textContent='No standalone price';prices.appendChild(none); }
      info.appendChild(prices);
      var action=document.createElement('button');action.type='button';action.className='text-action';action.textContent='View full draft details';
      action.addEventListener('click',function(){openProductDetail(product).catch(showDetailError);});
      info.appendChild(action);
      card.appendChild(info);ui.productList.appendChild(card);
    });
    ui.productsEmpty.hidden = shownProducts.length > 0;

    ui.categoryList.replaceChildren();
    menuCategories.forEach(function (category) {
      var card=document.createElement('article');card.className='category-card';
      var image=imageUrl(category.image_current_path);
      if(image){var img=document.createElement('img');img.src=image;img.alt='';img.loading='lazy';card.appendChild(img);}
      var content=document.createElement('div');
      var name=document.createElement('h3');name.textContent=category.name_en || 'Untitled category';content.appendChild(name);
      if(category.name_ur){var ur=document.createElement('div');ur.className='urdu';ur.textContent=category.name_ur;content.appendChild(ur);}
      var subs=state.subcategories.filter(function (x){return x.category_id===category.id;});
      var count=document.createElement('p');count.className='description';count.textContent=subs.length+' subcategories · sort '+category.sort_order+' · '+(category.is_active?'Active':'Hidden');content.appendChild(count);
      card.appendChild(content);ui.categoryList.appendChild(card);
    });
    ui.categoriesEmpty.hidden = menuCategories.length > 0;

    ui.dealList.replaceChildren();
    state.deals.filter(function(d){return !state.search || [d.title,d.title_ur,d.description_en,d.collection_name].some(function(x){return String(x||'').toLowerCase().includes(state.search.toLowerCase());});})
      .sort(function(a,b){return Number(a.sort_order)-Number(b.sort_order)||String(a.id).localeCompare(String(b.id));})
      .forEach(function(deal){
        var card=document.createElement('article');card.className='deal-card';
        var image=document.createElement('div');image.className='image-placeholder';image.textContent='✦';card.appendChild(image);
        var content=document.createElement('div');content.className='deal-copy';
        var title=document.createElement('h3');title.textContent=deal.title||'Untitled deal';content.appendChild(title);
        if(deal.title_ur){var ur=document.createElement('div');ur.className='urdu';ur.textContent=deal.title_ur;content.appendChild(ur);}
        if(deal.description_en){var desc=document.createElement('p');desc.className='description';desc.textContent=deal.description_en;content.appendChild(desc);}
        var collection=document.createElement('span');collection.className='meta';collection.textContent=deal.collection_name||'Offers';content.appendChild(collection);
        var status=document.createElement('div');status.className='meta-row';
        var active=document.createElement('span');active.className='meta '+(deal.is_active?'active':'off');active.textContent=deal.is_active?'Active':'Archived';status.appendChild(active);
        var available=document.createElement('span');available.className='meta '+(deal.is_available?'active':'off');available.textContent=deal.is_available?'Available':'Unavailable';status.appendChild(available);
        var count=document.createElement('span');count.className='meta';count.textContent=(deal.active_variant_count||0)+' variants';status.appendChild(count);
        content.appendChild(status);card.appendChild(content);
        var button=document.createElement('button');button.className='button secondary';button.type='button';button.textContent='Inspect deal';
        button.addEventListener('click',function(){openDealDetail(deal).catch(showDetailError);});card.appendChild(button);
        ui.dealList.appendChild(card);
      });
    ui.dealsEmpty.hidden = ui.dealList.childElementCount > 0;
  }

  function setTab(tab) {
    state.activeTab = tab;
    ui.tabs.forEach(function(button){var active=button.dataset.tab===tab;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
    ui.productSection.hidden=tab!=='products';ui.categorySection.hidden=tab!=='categories';ui.dealSection.hidden=tab!=='deals';
    ui.search.hidden = tab==='categories';
    ui.sectionKicker.textContent=tab==='products'?'MENU DRAFT':tab==='categories'?'CATEGORY STRUCTURE':'OFFERS DRAFT';
    ui.sectionHeading.textContent=tab==='products'?'Products':tab==='categories'?'Categories':'Deals & offers';
    ui.sectionDescription.textContent=tab==='products'?'Every item, variant and selling price saved in Admin.':tab==='categories'?'The menu categories and subcategories from Admin.':'Actual unpublished bundle definitions and included items from Admin.';
    render();
  }

  function createDetailSection(title) {
    var section=document.createElement('section');section.className='detail-section';
    var heading=document.createElement('h3');heading.textContent=title;section.appendChild(heading);return section;
  }
  function detailRow(parent,label,value) {
    var row=document.createElement('div');row.className='detail-row';
    var left=document.createElement('span');left.textContent=label;
    var right=document.createElement('strong');right.textContent=value;
    row.appendChild(left);row.appendChild(right);parent.appendChild(row);
  }
  function scheduleWindowNode(window) {
    var node=document.createElement('div');node.className='schedule-window';
    if(window.window_kind==='ONE_OFF'){
      node.textContent='One-time · '+text(window.starts_at)+' → '+text(window.ends_at);
    }else{
      var days=['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
      var day=days[Number(window.weekday_iso)]||'Weekly';
      node.textContent=day+' · '+(window.is_all_day?'All day':text(window.local_start)+'–'+text(window.local_end))+
        (window.effective_from||window.effective_to?' · '+text(window.effective_from||'Any date')+' to '+text(window.effective_to||'No end date'):'');
    }
    return node;
  }

  function openDialog(title,kicker) {
    ui.dialogTitle.textContent=title;ui.dialogKicker.textContent=kicker || 'DRAFT DETAILS';
    ui.dialogBody.replaceChildren();
    ui.dialog.showModal();
  }
  function showDetailError(error) {
    openDialog('Unable to load details','READ ERROR');
    var p=document.createElement('p');p.className='description';p.textContent=error&&error.message||'The draft details could not be loaded.';ui.dialogBody.appendChild(p);
  }
  async function openProductDetail(product) {
    openDialog(product.name_en || 'Product details','PRODUCT · UNPUBLISHED DRAFT');
    var loading=document.createElement('p');loading.className='loading-skeleton';loading.textContent='Loading exact variant settings, modifier assignments, branch availability and schedule…';ui.dialogBody.appendChild(loading);
    var results=await Promise.all([
      staffAction('catalog_modifier_assignments_read',{product_id:product.id}),
      staffAction('catalog_product_branch_availability_read',{product_id:product.id}),
      staffAction('catalog_product_schedule_assignment_read',{product_id:product.id})
    ]);
    if(results.some(function(r){return r.draft_revision!==state.draftRevision;})) throw new Error('The draft changed since the last preview refresh. Refresh the whole draft before inspecting this item.');
    ui.dialogBody.replaceChildren();
    var basics=createDetailSection('Product details');
    detailRow(basics,'Product type',product.product_kind || 'STANDARD');
    detailRow(basics,'Category',categoryName(product.category_id));
    detailRow(basics,'Subcategory',subcategoryName(product.subcategory_id) || 'None');
    detailRow(basics,'Featured',product.featured?'Yes':'No');
    (product.variants||[]).forEach(function(v){
      detailRow(basics,v.size_label, (v.is_standalone_sellable===false?'Deal-only · ':'')+(v.price==null?'No selling price':money(v.price))+' · '+(v.is_active?'Active':'Archived')+' · '+(v.is_available?'Available':'Unavailable'));
    });
    ui.dialogBody.appendChild(basics);
    var drink=state.drinkOptions.filter(function(x){return (product.variants||[]).some(function(v){return v.id===x.product_variant_id;});});
    if(drink.length){
      var section=createDetailSection('Drink size metadata');
      drink.forEach(function(row){detailRow(section,row.display_name,row.volume_ml==null?row.volume_key:Number(row.volume_ml)+' ml');});
      ui.dialogBody.appendChild(section);
    }
    var modifierResult=results[0],groups=Array.isArray(modifierResult.items)?modifierResult.items:[];
    if(groups.length){
      var mods=createDetailSection('Assigned extras, toppings and sauces');
      groups.forEach(function(groupDoc){
        if(!groupDoc.modifier_group)return;
        var g=groupDoc.modifier_group;
        detailRow(mods,g.name_en,g.selection_mode+' · '+g.min_select+'–'+g.max_select+' choices');
        (groupDoc.modifiers||[]).forEach(function(m){
          detailRow(mods,'  '+m.name_en,m.price_mode+(m.fixed_price==null?'':' · '+money(m.fixed_price)));
          (m.price_rules||[]).forEach(function(rule){detailRow(mods,'    '+rule.size_label,money(rule.price));});
        });
      });
      ui.dialogBody.appendChild(mods);
    }else{
      var noMods=createDetailSection('Modifiers');detailRow(noMods,'Assignments','No assigned groups returned');ui.dialogBody.appendChild(noMods);
    }
    var branchResult=results[1];
    var branches=Array.isArray(branchResult.branches)?branchResult.branches:[];
    var branchSection=createDetailSection('Branch-specific availability');
    branches.forEach(function(branch){
      detailRow(branchSection,branch.name+' · Product',branch.effective_available?'Available':'Unavailable');
      (branch.variants||[]).forEach(function(v){detailRow(branchSection,branch.name+' · '+v.size_label,v.effective_available?'Available':'Unavailable');});
    });
    if(!branches.length)detailRow(branchSection,'Branch overrides','No branch rows returned');
    ui.dialogBody.appendChild(branchSection);
    var assignments=Array.isArray(results[2].assignments)?results[2].assignments:[];
    var schedule=createDetailSection('Time availability');
    if(!assignments.length)detailRow(schedule,'Schedule','No product schedule assigned');
    var scheduleDetails=await Promise.all(assignments.map(function(a){return staffAction('catalog_schedule_detail_read',{schedule_set_id:a.schedule_set_id});}));
    scheduleDetails.forEach(function(detail,index){
      var assignment=assignments[index];
      if(detail.draft_revision!==state.draftRevision)throw new Error('A product schedule changed since this preview was loaded. Refresh the draft.');
      detailRow(schedule,assignment.branch_name||'All branches',assignment.schedule_name+' · '+assignment.timezone+' · '+(assignment.is_active?'Active':'Inactive'));
      (detail.windows||[]).forEach(function(window){schedule.appendChild(scheduleWindowNode(window));});
    });
    ui.dialogBody.appendChild(schedule);
  }

  async function openDealDetail(deal) {
    openDialog(deal.title || 'Deal details','DEAL · UNPUBLISHED DRAFT');
    var loading=document.createElement('p');loading.className='loading-skeleton';loading.textContent='Loading the saved bundle contents, exact variants and schedules…';ui.dialogBody.appendChild(loading);
    var result=await staffAction('catalog_deal_detail_read',{deal_id:deal.id});
    if(result.draft_revision!==state.draftRevision)throw new Error('The draft changed since the last preview refresh. Refresh the whole draft before inspecting this deal.');
    ui.dialogBody.replaceChildren();
    var basics=createDetailSection('Deal details');
    detailRow(basics,'Collection',deal.collection_name);
    detailRow(basics,'Status',result.deal&&result.deal.is_active?'Active':'Archived');
    detailRow(basics,'Available',result.deal&&result.deal.is_available?'Yes':'No');
    (result.variants||[]).forEach(function(vd){
      var v=vd.variant;
      detailRow(basics,v.variant_key+' · '+v.label_en,v.base_price==null?'Price not set':money(v.base_price)+' · '+v.pricing_mode);
    });
    if(result.deal&&result.deal.description_en){var desc=document.createElement('p');desc.className='description';desc.textContent=result.deal.description_en;basics.appendChild(desc);}
    ui.dialogBody.appendChild(basics);
    var component=createDetailSection('Included products and choices');
    (result.component_groups||[]).forEach(function(doc){
      var g=doc.group;detailRow(component,g.name_en,'Quantity '+g.min_units+'–'+g.max_units);
      (doc.options||[]).forEach(function(option){detailRow(component,option.product_name_en+' · '+option.variant_label,option.is_active?'Included':'Inactive');});
    });
    if(!(result.component_groups||[]).length)detailRow(component,'Contents','No component groups returned');
    ui.dialogBody.appendChild(component);
    var schedules=Array.isArray(result.schedule_assignments)?result.schedule_assignments:[];
    var schedule=createDetailSection('Deal availability');
    if(!schedules.length)detailRow(schedule,'Schedule','No direct deal schedule assignment');
    var scheduleDetails=await Promise.all(schedules.map(function(a){return staffAction('catalog_schedule_detail_read',{schedule_set_id:a.schedule_set_id});}));
    scheduleDetails.forEach(function(detail,index){
      var assignment=schedules[index];
      if(detail.draft_revision!==state.draftRevision)throw new Error('A deal schedule changed since this preview was loaded. Refresh the draft.');
      detailRow(schedule,assignment.branch_id||'All branches',(detail.schedule_set&&detail.schedule_set.name||assignment.schedule_set_id)+(assignment.is_active?' · Active':' · Inactive'));
      (detail.windows||[]).forEach(function(window){schedule.appendChild(scheduleWindowNode(window));});
    });
    ui.dialogBody.appendChild(schedule);
    if(result.branch_availability&&result.branch_availability.length){
      var br=createDetailSection('Branch availability');
      result.branch_availability.forEach(function(a){detailRow(br,a.branch_name,a.is_available?'Available':'Unavailable');});
      ui.dialogBody.appendChild(br);
    }
  }

  function showAuthenticated() {
    showPreview();
    ui.loginMessage.textContent = '';
  }
  async function signOut() {
    var token = state.accessToken;
    state.accessToken = null;
    state.refreshToken = null;
    state.expiresAt = 0;
    state.loaded = false;
    state.categories = [];
    state.subcategories = [];
    state.products = [];
    state.deals = [];
    state.modifiers = [];
    state.collections = [];
    state.schedules = [];
    state.drinkOptions = [];
    ui.loginPanel.hidden = false;
    ui.previewPanel.hidden = true;
    ui.loginEmail.value = '';
    ui.loginPassword.value = '';
    ui.loginMessage.textContent = 'You have been signed out.';
    if (token && cfg.supabaseUrl) {
      try {
        await requestJson(cfg.supabaseUrl.replace(/\/+$/, '') + '/auth/v1/logout', {
          method: 'POST',
          headers: { apikey: cfg.publishableKey, Authorization: 'Bearer ' + token, Accept: 'application/json' }
        });
      } catch (_) {}
    }
  }

  ui.loginForm.addEventListener('submit',async function(event){
    event.preventDefault();ui.loginButton.disabled=true;ui.loginMessage.textContent='Signing in securely…';
    try{
      await signIn(ui.loginEmail.value.trim(),ui.loginPassword.value);
      ui.loginPassword.value='';
      showAuthenticated();
      await loadDraft();
      if(!state.loaded)throw new Error(ui.connectionMessage.textContent||'You are not authorized to read the Admin draft.');
    }catch(error){signOut();ui.loginMessage.textContent=error&&error.message||'Sign-in failed.';}
    finally{ui.loginButton.disabled=false;}
  });
  ui.refreshButton.addEventListener('click',loadDraft);
  ui.signOutButton.addEventListener('click',signOut);
  ui.search.addEventListener('input',function(){state.search=ui.search.value.trim();render();});
  ui.tabs.forEach(function(button){button.addEventListener('click',function(){setTab(button.dataset.tab);});});
  byId('detail-close').addEventListener('click',function(){ui.dialog.close();});
  ui.dialog.addEventListener('click',function(event){if(event.target===ui.dialog)ui.dialog.close();});
  showLogin('');
})();