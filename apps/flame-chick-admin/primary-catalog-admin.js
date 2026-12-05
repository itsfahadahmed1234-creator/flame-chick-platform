/* Primary Flame Chick menu editor. Uses the shared authenticated Admin/Owner catalog command API. */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.FlameChickAdminPrimaryCatalog=api;
})(typeof window!=='undefined'?window:typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const READ={modifierGroups:'catalog_modifier_groups_list',modifierAssignments:'catalog_modifier_assignments_read',drinkOptions:'catalog_drink_options_list',productScheduleAssignment:'catalog_product_schedule_assignment_read',categories:'catalog_categories_list',subcategories:'catalog_subcategories_list',products:'catalog_products_list',productBranchAvailability:'catalog_product_branch_availability_read',collections:'catalog_deal_collections_list',schedules:'catalog_schedule_sets_list',deals:'catalog_deals_list',dealDetail:'catalog_deal_detail_read',scheduleDetail:'catalog_schedule_detail_read',publicationHistory:'catalog_publication_history'};
  // One-time baseline approval recorded by the user on 2026-12-04.
  // Bootstrap is permitted only while the exact previously-live publication
  // and the exact approved draft revision still match; no broader catch-up
  // publication is allowed during Admin initialization.
  const INITIAL_APPROVED_BASELINE=Object.freeze({
    draftRevision:122,
    currentPublicationNumber:2,
    currentDraftRevision:92,
    currentPublicationId:'2e3d2cd4-40ba-4a97-b683-a09e3d5aea86',
    currentSnapshotSha256:'8062b1961ee2c9e7668ed4039c9d2396c0fe66a7571a2591b1146eea113913c5',
    requestId:'9b8a8f0d-3420-4a1b-9e4d-d47a1e0bc122'
  });
  function decideInitialBaselinePublication(history,draftRevision){
    if(!isObj(history)||history.ok!==true||!Array.isArray(history.items))
      return {kind:'invalid-history'};
    const current=history.items.filter(item=>item&&item.isCurrent===true);
    if(current.length!==1)return {kind:'current-publication-ambiguous'};
    const published=current[0];
    if(Number.isSafeInteger(published.draftRevision)&&published.draftRevision>=INITIAL_APPROVED_BASELINE.draftRevision)
      return {kind:'already-published',publicationNumber:published.publicationNumber,draftRevision:published.draftRevision};
    const exactPrevious=
      published.publicationNumber===INITIAL_APPROVED_BASELINE.currentPublicationNumber&&
      published.draftRevision===INITIAL_APPROVED_BASELINE.currentDraftRevision&&
      published.publicationId===INITIAL_APPROVED_BASELINE.currentPublicationId&&
      published.snapshotSha256===INITIAL_APPROVED_BASELINE.currentSnapshotSha256;
    if(!exactPrevious)return {kind:'live-publication-changed'};
    if(draftRevision!==INITIAL_APPROVED_BASELINE.draftRevision)return {kind:'draft-revision-changed'};
    return {kind:'publish',expectedRevision:INITIAL_APPROVED_BASELINE.draftRevision,requestId:INITIAL_APPROVED_BASELINE.requestId};
  }
  const WRITE={modifierGroup:'catalog_modifier_group_upsert',modifierAssignment:'catalog_modifier_assignment_upsert',drinkOption:'catalog_drink_option_upsert',productScheduleAssignment:'catalog_product_schedule_assignment_upsert',category:'catalog_category_upsert',subcategory:'catalog_subcategory_upsert',product:'catalog_product_upsert',productBranchAvailability:'catalog_product_branch_availability_upsert',collection:'catalog_deal_collection_upsert',deal:'catalog_deal_upsert',components:'catalog_deal_components_upsert',mappings:'catalog_deal_variant_options_upsert',schedule:'catalog_schedule_set_upsert',assignment:'catalog_deal_schedule_assignment_upsert'};
  const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  function normalizePrimaryCatalogSection(page){
    if(page==='menu')return 'products';
    return ['products','categories','deals','modifiers'].includes(page)?page:null;
  }
  function text(v,max,label,required){const s=String(v==null?'':v).trim();if(required&&!s)throw Error(label+' is required.');if(s.length>max)throw Error(label+' is too long.');return s||null;}
  function amount(v,label,required){const s=String(v==null?'':v).trim();if(!s){if(required)throw Error(label+' is required for a standalone-sellable variant.');return null;}const n=Number(s);if(!Number.isFinite(n)||n<0||Math.round(n*100)!==n*100)throw Error(label+' must be a non-negative amount with up to two decimals.');return n;}
  function normalizeProductDraft(form){
    if(!isObj(form))throw Error('Product form data is invalid.');
    const variants=Array.isArray(form.variants)?form.variants:[];
    if(!variants.length||variants.length>50)throw Error('Add between 1 and 50 variants.');
    const seen=new Set();
    const rows=variants.map((r,i)=>{
      const key=String(r.size_key||'').trim().toUpperCase();
      if(!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(key)||seen.has(key))throw Error('Variant '+(i+1)+' needs a unique valid key.');
      seen.add(key);
      const kind=r.variant_kind||'standard';
      if(!['standard','portion','flavour','pack','volume'].includes(kind))throw Error('Unsupported variant type.');
      const standalone=r.is_standalone_sellable!==false;
      const qty=r.pack_quantity===''||r.pack_quantity==null?null:Number(r.pack_quantity);
      const unit=text(r.pack_unit,24,'Pack unit',false);
      if(kind==='pack'){if(!Number.isSafeInteger(qty)||qty<1||!unit)throw Error('Pack variants need a positive pack quantity and unit.');}
      else if(qty!==null||unit!==null)throw Error('Only pack variants may have pack quantity and unit.');
      return {...(r.id?{id:r.id}:{}),size_key:key,size_label:text(r.size_label,80,'Variant label',true),
        price:amount(r.price,'Variant price',standalone),variant_kind:kind,pack_quantity:qty,pack_unit:unit,
        is_standalone_sellable:standalone,sort_order:i+1,is_active:r.is_active!==false,is_available:r.is_available!==false};
    });
    const productKind=String(form.product_kind||'STANDARD').toUpperCase();if(!PRODUCT_KINDS.some(item=>item.key===productKind))throw Error('Choose a valid product type.');
    return {...(form.id?{id:form.id}:{}),product_kind:productKind,category_id:text(form.category_id,64,'Menu category',true),
      name_en:text(form.name_en,120,'Product name',true),name_ur:text(form.name_ur,120,'Urdu name',false),
      description_en:text(form.description_en,2000,'Description',false),description_ur:text(form.description_ur,2000,'Urdu description',false),
      subcategory_id:text(form.subcategory_id,64,'Subcategory',false),featured:form.featured===true,sort_order:Number.isSafeInteger(form.sort_order)&&form.sort_order>=0?form.sort_order:0,
      is_active:form.is_active!==false,is_available:form.is_available!==false,variants:rows};
  }
  const PRODUCT_KINDS=Object.freeze([
    {key:'STANDARD',label:'Standard item',hint:'A normal menu item with one price or customer choices.',icon:'🍽️'},
    {key:'PIZZA',label:'Pizza',hint:'Size choices, optional crust styles and topping groups.',icon:'🍕'},
    {key:'BURGER',label:'Burger',hint:'Single/double choices and optional extras or sauces.',icon:'🍔'},
    {key:'SANDWICH',label:'Sandwich / Wrap',hint:'Optional size or filling choices and add-ons.',icon:'🥪'},
    {key:'DRINK',label:'Drink',hint:'Bottle/can volumes, each with its own price.',icon:'🥤'},
    {key:'SHAKE',label:'Shake / Smoothie',hint:'Cup sizes and optional extras.',icon:'🥤'},
    {key:'SIDE',label:'Side / Extra',hint:'Portion sizes or pack quantities.',icon:'🍟'},
    {key:'PLATTER',label:'Platter / Meal',hint:'A meal item with its own portions and optional add-ons.',icon:'🍱'},
    {key:'DESSERT',label:'Dessert',hint:'Single serving or multiple portion sizes.',icon:'🍰'},
    {key:'CUSTOM',label:'Other / Custom',hint:'Configure this item without a preset.',icon:'✳️'}
  ]);
  function productKindMeta(kind){return PRODUCT_KINDS.find(item=>item.key===kind)||PRODUCT_KINDS[0];}
  const PRODUCT_KIND_CHOICES=Object.freeze(['STANDARD','BURGER','SANDWICH','DRINK','SIDE','PLATTER']);
  function visibleProductKinds(current){return PRODUCT_KINDS.filter(item=>PRODUCT_KIND_CHOICES.includes(item.key)||item.key===current);}
  const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function normalizeBranchAvailabilityDraft(productId,product,branches){
    if(!UUID_RE.test(String(productId||''))||!isObj(product)||product.id!==productId||!Array.isArray(branches)||branches.length<1||branches.length>100)
      throw Error('Branch availability context is invalid. Refresh the selected product before saving.');
    const variants=Array.isArray(product.variants)?product.variants:[];
    if(variants.length>50)throw Error('This product has too many variants for one branch availability save.');
    const branchIds=new Set();
    const normalized=branches.map((branch,index)=>{
      if(!isObj(branch)||!UUID_RE.test(String(branch.id||''))||branchIds.has(branch.id))throw Error('Branch '+(index+1)+' has an invalid or duplicate ID.');
      branchIds.add(branch.id);
      const productAvailable=branch.product_available===null?null:branch.product_available;
      if(productAvailable!==null&&typeof productAvailable!=='boolean')throw Error('Choose a valid product availability setting for '+(branch.name||'this branch')+'.');
      if(!Array.isArray(branch.variants)||branch.variants.length!==variants.length)throw Error('Every variant must be included for '+(branch.name||'this branch')+'.');
      if(branch.is_active!==true&&(productAvailable!==null||branch.variants.some(item=>item.is_available!==null)))
        throw Error('Inactive branches can only inherit global availability; reset their overrides.');
      if(productAvailable===true&&(product.is_active!==true||product.is_available!==true))
        throw Error('A branch cannot make a globally inactive or unavailable product available.');
      const seen=new Set();
      const rows=branch.variants.map(item=>{
        if(!isObj(item)||!UUID_RE.test(String(item.product_variant_id||''))||seen.has(item.product_variant_id))
          throw Error('A branch variant ID is invalid or duplicated.');
        seen.add(item.product_variant_id);
        const variant=variants.find(row=>row&&row.id===item.product_variant_id);
        if(!variant)throw Error('A branch availability row refers to a variant outside this product.');
        const value=item.is_available===null?null:item.is_available;
        if(value!==null&&typeof value!=='boolean')throw Error('Choose a valid availability setting for '+variant.size_label+'.');
        if(value===true&&(product.is_active!==true||product.is_available!==true||variant.is_active!==true||variant.is_available!==true))
          throw Error('A branch cannot reactivate a globally inactive or unavailable variant.');
        if(value===true&&branch.product_available===false)
          throw Error('A variant cannot be available while the whole product is unavailable at this branch.');
        return {product_variant_id:item.product_variant_id,is_available:value};
      });
      if(seen.size!==variants.length)throw Error('Every product variant must be included in the branch availability save.');
      return {branch_id:branch.id,product_available:productAvailable,variants:rows};
    });
    return {product_id:productId,branches:normalized};
  }
  function verifyBranchAvailabilityReadback(record,expected){
    if(!isObj(record)||!Array.isArray(record.branches))
      throw Error('Branch availability read-back is incomplete.');
    const actualBranches=new Map(record.branches.map(branch=>[branch.id,branch]));
    for(const wanted of expected.branches){
      const actual=actualBranches.get(wanted.branch_id);
      if(!actual||actual.product_override!==wanted.product_available||!Array.isArray(actual.variants)||
        actual.variants.length!==wanted.variants.length)
        throw Error('Branch product availability read-back did not match.');
      const actualVariants=new Map(actual.variants.map(variant=>[variant.id,variant]));
      for(const row of wanted.variants){
        const found=actualVariants.get(row.product_variant_id);
        if(!found||found.override!==row.is_available)throw Error('Branch variant availability read-back did not match.');
      }
    }
    return true;
  }
  const MODIFIER_PRICE_MODES=['FREE','FIXED','BY_SIZE'];
  const MODIFIER_SELECTION_MODES=['ONE_OPTIONAL','ONE_REQUIRED','MULTIPLE_OPTIONAL','MULTIPLE_REQUIRED'];
  function modifierPrice(v,label,required){
    const raw=String(v==null?'':v).trim();
    if(!raw){if(required)throw Error(label+' is required.');return null;}
    const n=Number(raw);
    if(!Number.isFinite(n)||n<0||Math.round(n*100)!==n*100||n>9999999999.99)throw Error(label+' must be a non-negative PKR amount with up to two decimals.');
    return n;
  }
  function normalizeModifierGroupDraft(form,existingGroup=null){
    if(!isObj(form))throw Error('Modifier group form data is invalid.');
    const selection=String(form.selection_mode||'ONE_OPTIONAL');
    if(!MODIFIER_SELECTION_MODES.includes(selection))throw Error('Choose a valid modifier selection rule.');
    let min=Number(form.min_select),max=Number(form.max_select);
    if(selection==='ONE_OPTIONAL'){min=0;max=1;}
    else if(selection==='ONE_REQUIRED'){min=1;max=1;}
    else{
      if(!Number.isSafeInteger(min)||!Number.isSafeInteger(max)||min<0||max<1||max>50||min>max)throw Error('Modifier selection limits must be whole numbers from 0 to 50, with minimum no greater than maximum.');
      if(selection==='MULTIPLE_REQUIRED'&&min<1)throw Error('A required multi-select group must require at least one option.');
      if(selection==='MULTIPLE_OPTIONAL'&&min!==0)throw Error('An optional multi-select group must have a minimum of zero.');
    }
    const rows=Array.isArray(form.modifiers)?form.modifiers:[];
    if(rows.length<1||rows.length>50)throw Error('A modifier group must contain between 1 and 50 options.');
    const seen=new Set();
    const modifiers=rows.map((row,index)=>{
      const name=text(row.name_en,120,'Modifier option name',true),nameKey=name.toLocaleLowerCase();
      if(seen.has(nameKey))throw Error('Modifier option names must be unique within a group.');
      seen.add(nameKey);
      const id=row.id||null,previous=existingGroup&&Array.isArray(existingGroup.modifiers)?existingGroup.modifiers.find(x=>x&&x.id===id):null;
      if(id&&!previous)throw Error('A modifier option ID does not belong to the selected group.');
      const mode=String(row.price_mode||'FREE');
      if(!MODIFIER_PRICE_MODES.includes(mode))throw Error('Choose FREE, FIXED or BY_SIZE pricing for each option.');
      if(previous&&previous.price_mode==='BY_SIZE'&&mode!=='BY_SIZE')throw Error('This option already has product-specific BY_SIZE prices. Keep its pricing mode or archive it and create a replacement option; existing variant rules are not changed here.');
      const fixed=mode==='FIXED'?modifierPrice(row.fixed_price,'Fixed modifier price',true):null;
      return {...(id?{id}:{}),name_en:name,name_ur:text(row.name_ur,120,'Urdu option name',false),
        price_mode:mode,fixed_price:fixed,sort_order:index+1,is_active:row.is_active!==false};
    });
    if(form.is_active!==false&&!modifiers.some(x=>x.is_active))throw Error('An active modifier group needs at least one active option.');
    if(form.is_active!==false&&selection==='MULTIPLE_REQUIRED'&&modifiers.filter(x=>x.is_active).length<min)throw Error('A required multi-select group needs at least as many active options as its minimum selection count.');
    const sort=Number(form.sort_order??0);
    if(!Number.isSafeInteger(sort)||sort<0)throw Error('Modifier group display order must be a non-negative whole number.');
    return {...(form.id?{id:form.id}:{}),name_en:text(form.name_en,120,'Modifier group name',true),
      name_ur:text(form.name_ur,120,'Urdu group name',false),standalone_only:form.standalone_only!==false,
      selection_mode:selection,min_select:min,max_select:max,sort_order:sort,
      is_active:form.is_active!==false,modifiers};
  }
  function verifyModifierGroupReadback(record,expected){
    if(!isObj(record)||!isObj(record.group)||!Array.isArray(record.modifiers))throw Error('The saved modifier group did not return its complete aggregate read-back.');
    const group=record.group;
    if((expected.id&&group.id!==expected.id)||group.name_en!==expected.name_en||group.name_ur!==(expected.name_ur??null)||
       group.standalone_only!==expected.standalone_only||group.selection_mode!==expected.selection_mode||
       Number(group.min_select)!==expected.min_select||Number(group.max_select)!==expected.max_select||
       Number(group.sort_order)!==expected.sort_order||group.is_active!==expected.is_active||
       record.modifiers.length!==expected.modifiers.length)throw Error('Modifier group read-back did not match the saved definition.');
    const seen=new Set();
    expected.modifiers.forEach((wanted,index)=>{
      const actual=wanted.id?record.modifiers.find(x=>x.id===wanted.id):record.modifiers.find(x=>x.name_en===wanted.name_en&&Number(x.sort_order)===wanted.sort_order);
      if(!actual||seen.has(actual.id)||actual.name_en!==wanted.name_en||actual.name_ur!==(wanted.name_ur??null)||
         actual.price_mode!==wanted.price_mode||
         (wanted.fixed_price==null?actual.fixed_price!=null:!moneyMatches(actual.fixed_price,wanted.fixed_price))||
         Number(actual.sort_order)!==wanted.sort_order||actual.is_active!==wanted.is_active)
        throw Error('Modifier option read-back failed for '+wanted.name_en+'.');
      seen.add(actual.id);
    });
    return true;
  }
  function buildModifierAssignmentPayload(input){
    if(!isObj(input)||!isObj(input.product)||!isObj(input.group))throw Error('Product modifier assignment context is missing.');
    const product=input.product,group=input.group,assignment=input.assignment||null;
    if(!product.id||!group.id)throw Error('A product and modifier group ID are required.');
    if(group.is_active!==true||group.standalone_only!==true)throw Error('Only active standalone-item modifier groups may be assigned in the Flame Chick editor.');
    if(!Array.isArray(product.variants)||!product.variants.some(v=>v&&v.is_active!==false&&v.is_standalone_sellable!==false))
      throw Error('This product has no active standalone-sellable variant for modifier assignment.');
    const entries=Array.isArray(input.priceEntries)?input.priceEntries:[];
    const seen=new Set(),existing=[];
    (assignment&&Array.isArray(assignment.modifiers)?assignment.modifiers:[]).forEach(option=>{
      (option.price_rules||[]).forEach(rule=>existing.push({modifier_id:option.id,product_variant_id:rule.product_variant_id,price:Number(rule.price)}));
    });
    const existingMap=new Map(existing.map(x=>[x.modifier_id+':'+x.product_variant_id,x]));
    const price_rules=[],remove_price_rules=[];
    entries.forEach(entry=>{
      const key=entry.modifier_id+':'+entry.product_variant_id;
      if(seen.has(key))throw Error('A modifier price row was submitted more than once.');
      seen.add(key);
      const option=(group.modifiers||[]).find(x=>x&&x.id===entry.modifier_id);
      const variant=product.variants.find(x=>x&&x.id===entry.product_variant_id);
      if(!option||option.price_mode!=='BY_SIZE')throw Error('Only BY_SIZE modifier options can have per-variant price rules.');
      if(!variant)throw Error('A modifier price rule refers to a variant outside this product.');
      const prior=existingMap.get(key);
      if(entry.remove===true){
        if(!prior)throw Error('A price rule cannot be removed because it no longer exists. Refresh the product assignment.');
        remove_price_rules.push({modifier_id:entry.modifier_id,product_variant_id:entry.product_variant_id});
        return;
      }
      const raw=String(entry.price==null?'':entry.price).trim();
      if(prior&&raw!==''&&moneyMatches(raw,prior.price))return;
      if(option.is_active===false)throw Error('Archived modifier options can only retain their existing per-variant prices or have those rules explicitly removed.');
      if(!raw){
        if(prior)throw Error('An existing per-variant price is blank. Use the explicit Remove rule checkbox to delete it.');
        return;
      }
      if(variant.is_active===false||variant.is_standalone_sellable===false)
        throw Error('New BY_SIZE prices can only be set on active standalone-sellable variants. Existing deal-only or inactive rules can only be explicitly removed.');
      const price=modifierPrice(raw,'Price for '+option.name_en+' / '+variant.size_label,true);
      price_rules.push({modifier_id:entry.modifier_id,product_variant_id:entry.product_variant_id,price});
    });
    const sort=Number(input.sort_order??0);
    if(!Number.isSafeInteger(sort)||sort<0)throw Error('Modifier assignment order must be a non-negative whole number.');
    return {...(assignment&&assignment.assignment_id?{id:assignment.assignment_id}:{}),
      modifier_group_id:group.id,product_id:product.id,is_active:input.is_active===true,
      sort_order:sort,price_rules,remove_price_rules};
  }
  function verifyModifierAssignmentReadback(record,expected){
    if(!isObj(record)||!isObj(record.assignment)||!Array.isArray(record.price_rules))throw Error('The saved product modifier assignment did not return its complete read-back.');
    const a=record.assignment;
    if((expected.id&&a.id!==expected.id)||a.modifier_group_id!==expected.modifier_group_id||a.product_id!==expected.product_id||
       a.is_active!==expected.is_active||Number(a.sort_order)!==expected.sort_order)
      throw Error('Product modifier assignment read-back did not match the saved assignment.');
    for(const rule of expected.price_rules){
      const actual=record.price_rules.find(x=>x.modifier_id===rule.modifier_id&&x.product_variant_id===rule.product_variant_id);
      if(!actual||!moneyMatches(actual.price,rule.price))throw Error('Per-variant price read-back failed for modifier '+rule.modifier_id+'.');
    }
    for(const rule of expected.remove_price_rules){
      if(record.price_rules.some(x=>x.modifier_id===rule.modifier_id&&x.product_variant_id===rule.product_variant_id))
        throw Error('A requested per-variant price removal was not reflected in the read-back.');
    }
    return true;
  }
  function buildFixedComponentGroups(components,existingGroups=[]){
    if(!Array.isArray(components)||components.length<1||components.length>40)throw Error('A fixed deal needs 1–40 component groups.');
    const retainedGroupIds=new Set();
    const groups=components.map((c,i)=>{
      const label=text(c.display_name,120,'Component label',true),q=Number(c.quantity);
      if(!Number.isSafeInteger(q)||q<1||q>100)throw Error('Component quantity must be a whole number from 1 to 100.');
      const burger=/burger/i.test(label),submitted=Array.isArray(c.options)?c.options:[{option_id:c.option_id,product_variant_id:c.product_variant_id}];
      if(!submitted.length||submitted.length>40)throw Error(label+' needs between 1 and 40 active choices.');
      if(!burger&&submitted.length!==1)throw Error('Only Burger groups may contain customer-selectable choices.');
      const repeat=c.allow_repeat_option===undefined?q>1:c.allow_repeat_option===true,maxPer=repeat?Number(c.max_units_per_option??q):null;
      if(repeat&&(!Number.isSafeInteger(maxPer)||maxPer<1||maxPer>q))throw Error(label+' has an invalid per-choice repeat limit.');
      if(burger&&repeat&&maxPer!==q)throw Error(label+' must allow each burger choice up to the required quantity ('+q+').');
      if(!repeat&&q>submitted.length)throw Error(label+' needs at least '+q+' distinct choices because repeats are disabled.');
      if(c.group_id)retainedGroupIds.add(c.group_id);
      const priorGroup=existingGroups.find(doc=>doc&&doc.group&&doc.group.id===c.group_id),priorOptions=priorGroup&&Array.isArray(priorGroup.options)?priorGroup.options:[];
      const seen=new Set(),representedIds=new Set(),representedVariants=new Set();
      const options=submitted.map((option,optionIndex)=>{
        const variant=text(option.product_variant_id,64,'Product variant',true);
        if(seen.has(variant))throw Error(label+' contains the same product variant more than once.');
        seen.add(variant);
        const old=priorOptions.find(row=>(option.option_id&&row.id===option.option_id)||row.product_variant_id===variant),id=option.option_id||(old&&old.id)||null;
        if(id)representedIds.add(id);representedVariants.add(variant);
        return {...(id?{id}:{}),product_variant_id:variant,sort_order:optionIndex+1,is_active:true};
      });
      priorOptions.forEach(old=>{
        if(!old||!old.id||representedIds.has(old.id)||representedVariants.has(old.product_variant_id))return;
        options.push({id:old.id,product_variant_id:old.product_variant_id,sort_order:Number(old.sort_order)||options.length+1,is_active:false});
      });
      return {...(c.group_id?{id:c.group_id}:{}),name_en:label,name_ur:null,min_units:q,max_units:q,
        allow_repeat_option:repeat,max_units_per_option:maxPer,sort_order:i+1,is_active:true,options};
    });
    for(const doc of existingGroups){
      const group=doc&&doc.group,rows=doc&&doc.options;
      if(!group||!group.id||retainedGroupIds.has(group.id))continue;
      if(!Array.isArray(rows))throw Error('Existing deal component options could not be read safely.');
      groups.push({id:group.id,name_en:group.name_en,name_ur:group.name_ur??null,min_units:Number(group.min_units),max_units:Number(group.max_units),
        allow_repeat_option:group.allow_repeat_option===true,max_units_per_option:group.max_units_per_option??null,
        sort_order:Number(group.sort_order)||0,is_active:false,
        options:rows.map(option=>({id:option.id,product_variant_id:option.product_variant_id,sort_order:Number(option.sort_order)||0,is_active:false}))});
    }
    return {groups};
  }
  function isVariantLinkedToProduct(product,variant){
    if(!product||!variant||!Array.isArray(product.variants))return false;
    if(!product.variants.some(row=>row&&row.id===variant.id))return false;
    return variant.product_id==null||variant.product_id===product.id;
  }
  function sameFixedDealComponents(currentGroups,submittedGroups){
    if(!Array.isArray(currentGroups)||!Array.isArray(submittedGroups)||currentGroups.length!==submittedGroups.length)return false;
    return currentGroups.every((current,index)=>{
      const submitted=submittedGroups[index];
      if(!submitted||current.group_id!==submitted.group_id||
        current.display_name!==submitted.display_name||
        Number(current.quantity)!==Number(submitted.quantity)||
        (current.allow_repeat_option===true)!==(submitted.allow_repeat_option===true)||
        (current.max_units_per_option==null?null:Number(current.max_units_per_option))!==
          (submitted.max_units_per_option==null?null:Number(submitted.max_units_per_option)))return false;
      const a=Array.isArray(current.options)?current.options:[];
      const b=Array.isArray(submitted.options)?submitted.options:[];
      if(a.length!==b.length)return false;
      return a.every((option,optionIndex)=>{
        const candidate=b[optionIndex];
        return !!candidate&&option.product_variant_id===candidate.product_variant_id&&
          (option.product_id==null||candidate.product_id===option.product_id);
      });
    });
  }
  function optionQuantityCap(group){return group.allow_repeat_option===true?Number(group.max_units_per_option??group.max_units??group.min_units??1):1;}
  function buildIncludedMappings(detail){
    if(!isObj(detail)||!Array.isArray(detail.component_groups)||!Array.isArray(detail.variants)||detail.variants.length!==1)throw Error('Saved deal structure could not be verified.');
    const variantDoc=detail.variants[0],variant=variantDoc&&variantDoc.variant;
    if(!variant||!variant.id||variant.pricing_mode!=='FIXED_BUNDLE')throw Error('Deal must have one fixed-price variant.');
    const prior=Array.isArray(variantDoc.allowed_options)?variantDoc.allowed_options:[],options=[];let activeCount=0;
    detail.component_groups.forEach(doc=>{
      const group=doc&&doc.group,rows=doc&&doc.options;
      if(!group||!Array.isArray(rows))throw Error('A saved deal component could not be read.');
      const active=rows.filter(row=>row&&row.is_active===true);
      if(group.is_active===true){
        const q=Number(group.min_units),max=Number(group.max_units);
        if(!Number.isSafeInteger(q)||q<1||max!==q||!active.length)throw Error('Each active component group must have a fixed quantity and at least one linked choice.');
        if(active.length>1&&!/burger/i.test(String(group.name_en||'')))throw Error('Each group has one exact included variant.');
        if(group.allow_repeat_option!==true&&q>active.length)throw Error('A non-repeat group needs enough distinct choices to satisfy its quantity.');
        const cap=optionQuantityCap(group);if(!Number.isSafeInteger(cap)||cap<1||cap>q)throw Error('A component group has an invalid per-choice quantity limit.');
        if(/burger/i.test(String(group.name_en||''))&&group.allow_repeat_option===true&&cap!==q)throw Error('Burger choices must allow each selected burger up to the required group quantity ('+q+').');
        activeCount+=active.length;
      }
      for(const row of rows){
        if(!row||!row.id)throw Error('A saved deal component option has no identity.');
        const previous=prior.find(item=>item.component_option_id===row.id);
        if(group.is_active!==true&&row.is_active!==true&&!previous)continue;
        options.push({...(previous&&previous.id?{id:previous.id}:{}),component_option_id:row.id,pricing_treatment:'INCLUDED',unit_surcharge:0,
          max_quantity_per_deal:group.is_active===true?optionQuantityCap(group):(previous&&previous.max_quantity_per_deal!=null?Number(previous.max_quantity_per_deal):optionQuantityCap(group)),
          sort_order:options.length+1,is_active:group.is_active===true&&row.is_active===true});
      }
    });
    if(!activeCount)throw Error('Deal has no active included components.');
    if(options.filter(item=>item.is_active).length!==activeCount)throw Error('Every active component choice must have exactly one INCLUDED mapping.');
    return {deal_variant_id:variant.id,options};
  }
  const WEEKDAY_LABELS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  function karachiDateTimeInput(value){
    if(!value)return '';
    const date=new Date(value);
    if(!Number.isFinite(date.getTime()))return '';
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
    const map=Object.fromEntries(parts.map(part=>[part.type,part.value]));
    return map.year+'-'+map.month+'-'+map.day+'T'+map.hour+':'+map.minute;
  }
  function groupDealScheduleWindows(windows){
    if(!Array.isArray(windows)||windows.length>100)throw Error('The saved deal schedule contains an unsupported number of windows.');
    const weekly=new Map(),oneOff=[];
    windows.forEach(window=>{
      if(window.window_kind==='WEEKLY'){
        const key=[window.local_start||'',window.local_end||'',window.is_all_day===true?'1':'0',window.effective_from||'',window.effective_to||''].join('|');
        if(!weekly.has(key))weekly.set(key,{days:[],window_ids:{},local_start:window.local_start?String(window.local_start).slice(0,5):'',local_end:window.local_end?String(window.local_end).slice(0,5):'',is_all_day:window.is_all_day===true,effective_from:window.effective_from||'',effective_to:window.effective_to||''});
        const group=weekly.get(key),day=Number(window.weekday_iso);
        if(!Number.isInteger(day)||day<1||day>7)throw Error('The saved schedule contains an invalid weekday.');
        group.days.push(day);if(window.id)group.window_ids[String(day)]=window.id;
      }else if(window.window_kind==='ONE_OFF'){
        oneOff.push({id:window.id||null,starts_at:karachiDateTimeInput(window.starts_at),ends_at:karachiDateTimeInput(window.ends_at)});
      }else throw Error('The saved schedule contains an unsupported window type.');
    });
    return {weekly_windows:Array.from(weekly.values()).map(row=>({...row,days:Array.from(new Set(row.days)).sort((a,b)=>a-b)})),one_off_windows:oneOff};
  }
  function normalizeDealScheduleDraft(weeklyGroups,oneOffGroups,existingWindows=[]){
    if(!Array.isArray(weeklyGroups)||!Array.isArray(oneOffGroups)||!Array.isArray(existingWindows))
      throw Error('Deal schedule form is invalid.');
    if(weeklyGroups.length+oneOffGroups.length>100)throw Error('A deal schedule can contain at most 100 time-window groups.');
    const validDate=value=>{
      if(!value)return true;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
      const parsed=new Date(value+'T00:00:00Z');
      return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
    };
    const validLocalDateTime=value=>{
      if(!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value))return false;
      return validDate(value.slice(0,10));
    };
    const windows=[],reused=new Set();
    weeklyGroups.forEach((group,index)=>{
      if(!isObj(group))throw Error('Weekly time window '+(index+1)+' is invalid.');
      const days=Array.from(new Set((Array.isArray(group.days)?group.days:[]).map(Number)));
      if(!days.length||days.some(day=>!Number.isInteger(day)||day<1||day>7))
        throw Error('Choose at least one valid day for weekly time window '+(index+1)+'.');
      const allDay=group.is_all_day===true;
      const from=text(group.effective_from,10,'Start date',false),to=text(group.effective_to,10,'End date',false);
      if(!validDate(from)||!validDate(to)||(from&&to&&from>to))
        throw Error('Time-window date limits must be valid dates, and the end date cannot be earlier than the start date.');
      let start=null,end=null;
      if(!allDay){
        const startRaw=String(group.local_start||''),endRaw=String(group.local_end||'');
        if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(startRaw)||
           !/^([01]\d|2[0-3]):[0-5]\d$/.test(endRaw)||startRaw>=endRaw)
          throw Error('Enter a valid start and end time. Each period must finish later on the same day; split overnight periods into two windows.');
        start=startRaw+':00';end=endRaw+':00';
      }
      const idMap=isObj(group.window_ids)?group.window_ids:{};
      days.sort((a,b)=>a-b).forEach(day=>{
        const id=idMap[String(day)]||null;
        if(id){if(!UUID_RE.test(id)||reused.has(id))throw Error('A schedule window ID is invalid or duplicated.');reused.add(id);}
        windows.push({...id?{id}:{},window_kind:'WEEKLY',weekday_iso:day,local_start:start,local_end:end,is_all_day:allDay,
          starts_at:null,ends_at:null,effective_from:from,effective_to:to});
      });
    });
    oneOffGroups.forEach((group,index)=>{
      if(!isObj(group))throw Error('One-time window '+(index+1)+' is invalid.');
      const from=String(group.starts_at||''),to=String(group.ends_at||'');
      if(!validLocalDateTime(from)||!validLocalDateTime(to))
        throw Error('Enter valid start and end dates and times for each one-time window.');
      const starts=from+':00+05:00',ends=to+':00+05:00';
      if(Date.parse(starts)>=Date.parse(ends))throw Error('A one-time window must end after it starts.');
      const id=group.id||null;
      if(id){if(!UUID_RE.test(id)||reused.has(id))throw Error('A one-time schedule window ID is invalid or duplicated.');reused.add(id);}
      windows.push({...id?{id}:{},window_kind:'ONE_OFF',weekday_iso:null,local_start:null,local_end:null,is_all_day:false,
        starts_at:starts,ends_at:ends,effective_from:null,effective_to:null});
    });
    if(!windows.length)throw Error('Add at least one weekly or one-time availability window, or switch scheduling off.');
    if(windows.length>100)throw Error('A deal schedule can contain at most 100 actual day/time windows.');
    for(let day=1;day<=7;day++){
      const dayRows=windows.filter(row=>row.window_kind==='WEEKLY'&&row.weekday_iso===day);
      for(let i=0;i<dayRows.length;i++)for(let j=i+1;j<dayRows.length;j++){
        const a=dayRows[i],b=dayRows[j];
        const dateRangesDisjoint=(a.effective_to&&b.effective_from&&a.effective_to<b.effective_from)||
          (b.effective_to&&a.effective_from&&b.effective_to<a.effective_from);
        if(dateRangesDisjoint)continue;
        if(a.is_all_day||b.is_all_day||
          (a.local_start<b.local_end&&b.local_start<a.local_end))
          throw Error('Two weekly periods overlap on '+WEEKDAY_LABELS[day-1]+'. Adjust their hours or date ranges.');
      }
    }
    const oneOffRows=windows.filter(row=>row.window_kind==='ONE_OFF').sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
    for(let i=1;i<oneOffRows.length;i++)if(Date.parse(oneOffRows[i].starts_at)<Date.parse(oneOffRows[i-1].ends_at))
      throw Error('One-time availability periods cannot overlap.');
    const remove_window_ids=existingWindows.filter(window=>window&&window.id&&!reused.has(window.id)).map(window=>window.id);
    return {windows,remove_window_ids};
  }
  function verifyScheduleReadback(detail,expected){
    if(!isObj(detail)||!isObj(detail.schedule_set)||!Array.isArray(detail.windows)||
       detail.schedule_set.id!==expected.id||detail.schedule_set.timezone!=='Asia/Karachi'||
       detail.windows.length!==expected.windows.length)
      throw Error('The saved schedule identity or window count did not match the editor.');
    if(!sameDealSchedule(detail.windows,expected.windows,true,true))
      throw Error('The saved schedule windows did not match the editor.');
    return true;
  }
  function sameDealSchedule(currentWindows,submittedWindows,enabled=true,currentEnabled=true){
    if(enabled!==currentEnabled)return false;
    if(!enabled)return true;
    const simplify=rows=>(Array.isArray(rows)?rows:[]).map(window=>({
      window_kind:window.window_kind,weekday_iso:window.weekday_iso==null?null:Number(window.weekday_iso),
      local_start:window.local_start||null,local_end:window.local_end||null,is_all_day:window.is_all_day===true,
      starts_at:window.starts_at?new Date(window.starts_at).toISOString():null,
      ends_at:window.ends_at?new Date(window.ends_at).toISOString():null,
      effective_from:window.effective_from||null,effective_to:window.effective_to||null
    })).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return JSON.stringify(simplify(currentWindows))===JSON.stringify(simplify(submittedWindows));
  }
  function buildFixedDealEditDraft(detail,schedules=[],scheduleDetail=null,expectedDealId=null,expectedTitle=null){
    if(!isObj(detail)||!isObj(detail.deal)||!Array.isArray(detail.component_groups)||!Array.isArray(detail.variants)||detail.variants.length!==1)throw Error('The saved deal is not a supported single-variant fixed bundle.');
    if(expectedDealId)assertDealIdentity(detail,expectedDealId,expectedTitle);
    const variantDoc=detail.variants[0],variant=variantDoc&&variantDoc.variant,deal=detail.deal;
    if(!variant||!variant.id||variant.pricing_mode!=='FIXED_BUNDLE'||deal.is_active!==variant.is_active||!moneyMatches(variant.base_price,variant.base_price))throw Error('Only consistent fixed-price deal records can be edited here.');
    const groups=detail.component_groups.filter(doc=>doc&&doc.group&&doc.group.is_active===true);
    const mappings=Array.isArray(variantDoc.allowed_options)?variantDoc.allowed_options.filter(item=>item.is_active===true):[];
    const activeCount=groups.reduce((n,doc)=>n+(doc.options||[]).filter(option=>option&&option.is_active===true).length,0);
    if(!groups.length||activeCount!==mappings.length)throw Error('The active deal contents or choice mappings are incomplete; inspect before editing.');
    const components=groups.map(doc=>{
      const group=doc.group,active=(doc.options||[]).filter(row=>row&&row.is_active===true),q=Number(group.min_units);
      if(!Number.isSafeInteger(q)||q<1||Number(group.max_units)!==q||!active.length)throw Error('This deal uses a variable component quantity that is not enabled in the fixed-price editor.');
      if(active.length>1&&!/burger/i.test(String(group.name_en||'')))throw Error('Only Burger groups may contain multiple included choices in this editor.');
      if(group.allow_repeat_option!==true&&q>active.length)throw Error('A non-repeat component group does not have enough distinct choices to satisfy its quantity.');
      const cap=optionQuantityCap(group);if(!Number.isSafeInteger(cap)||cap<1||cap>q)throw Error('A component group has an invalid per-choice quantity limit.');
      const options=active.map(option=>{
        const mapping=mappings.find(item=>item.component_option_id===option.id);
        if(!mapping||mapping.pricing_treatment!=='INCLUDED'||Number(mapping.unit_surcharge)!==0||Number(mapping.max_quantity_per_deal)!==cap||mapping.product_variant_id!==option.product_variant_id)throw Error('This deal has a non-INCLUDED or inconsistent choice mapping and cannot be edited safely.');
        return {option_id:option.id,product_id:option.product_id,product_variant_id:option.product_variant_id};
      });
      const repeat=group.allow_repeat_option===true,isBurger=/burger/i.test(String(group.name_en||''));
      return {group_id:group.id,display_name:group.name_en,quantity:q,allow_repeat_option:repeat,
        max_units_per_option:repeat&&isBurger?q:(group.max_units_per_option??null),options};
    });
    const activeAssignments=(detail.schedule_assignments||[]).filter(item=>item.is_active===true);
    if(activeAssignments.length>1||activeAssignments.some(item=>item.branch_id!==null))throw Error('This deal has multiple or branch-specific schedules. The current editor will not overwrite them.');
    const assignment=activeAssignments[0]||null;
    let scheduleDraft={enabled:false,id:null,name:deal.title+' availability',timezone:'Asia/Karachi',windows:[],one_off_windows:[],existingWindows:[]};
    if(assignment){
      const schedule=schedules.find(item=>item.id===assignment.schedule_set_id);
      if(!schedule||!isObj(scheduleDetail)||!isObj(scheduleDetail.schedule_set)||
         scheduleDetail.schedule_set.id!==schedule.id||scheduleDetail.schedule_set.timezone!=='Asia/Karachi'||
         !Array.isArray(scheduleDetail.windows))throw Error('This deal uses an unsupported or incomplete schedule. Refresh and inspect its schedule before editing.');
      const grouped=groupDealScheduleWindows(scheduleDetail.windows);
      scheduleDraft={enabled:true,id:schedule.id,assignmentId:assignment.id,name:schedule.name,timezone:schedule.timezone,
        weekly_windows:grouped.weekly_windows,one_off_windows:grouped.one_off_windows,existingWindows:scheduleDetail.windows};
    }
    return {dealDraft:{id:deal.id,collection_id:deal.collection_id,title:deal.title,description_en:deal.description_en||'',base_price:String(variant.base_price),sort_order:Number(deal.sort_order)||0,is_active:deal.is_active===true,is_available:deal.is_available!==false,scheduleId:assignment?assignment.schedule_set_id:null,schedule:scheduleDraft},components};
  }
  function moneyMatches(actual, expected) {
    const a = Number(actual), b = Number(expected);
    return Number.isFinite(a) && Number.isFinite(b) && Math.round(a * 100) === Math.round(b * 100);
  }
  function verifyFixedDealDetail(detail, expected) {
    if(!isObj(detail)||!isObj(detail.deal)||!Array.isArray(detail.component_groups)||!Array.isArray(detail.variants)||detail.variants.length!==1)throw Error('The saved deal did not return a complete, single-variant detail record.');
    const deal=detail.deal,variantDoc=detail.variants[0],variant=variantDoc&&variantDoc.variant,expectedActive=expected&&expected.active===true;
    if(expected.dealId&&deal.id!==expected.dealId)throw Error('The saved deal ID did not match the selected editor deal.');
    if(expected.title&&deal.title!==expected.title)throw Error('The saved deal title did not match the editor.');
    if(!variant||variant.pricing_mode!=='FIXED_BUNDLE'||deal.is_active!==expectedActive||variant.is_active!==expectedActive||!moneyMatches(variant.base_price,expected.basePrice)||(typeof expected.isAvailable==='boolean'&&deal.is_available!==expected.isAvailable)||(Number.isSafeInteger(expected.sortOrder)&&Number(deal.sort_order)!==expected.sortOrder))
      throw Error('The deal activation state, availability or fixed base price did not match the saved draft.');
    const wanted=(expected.components||[]).map(item=>item.options?item:{...item,options:[{product_variant_id:item.product_variant_id}]});
    const activeGroups=detail.component_groups.filter(doc=>doc&&doc.group&&doc.group.is_active===true);
    if(activeGroups.length!==wanted.length)throw Error('The saved deal component group count did not match the fixed deal draft.');
    const expectedById=new Map();let expectedCount=0;
    activeGroups.forEach((doc,index)=>{
      const group=doc.group,rows=doc.options,wantedGroup=wanted[index],activeRows=Array.isArray(rows)?rows.filter(row=>row&&row.is_active===true):[];
      const expectedRepeat=typeof (wantedGroup&&wantedGroup.allow_repeat_option)==='boolean'?wantedGroup.allow_repeat_option:undefined;
      const expectedLimit=wantedGroup&&wantedGroup.max_units_per_option!==undefined?wantedGroup.max_units_per_option:undefined;
      const actualLimit=group.max_units_per_option==null?null:Number(group.max_units_per_option);
      const repeatMismatch=expectedRepeat!==undefined&&(group.allow_repeat_option===true)!==expectedRepeat;
      const limitMismatch=expectedLimit!==undefined&&actualLimit!==(expectedLimit==null?null:Number(expectedLimit));
      if(!wantedGroup||group.name_en!==wantedGroup.display_name||Number(group.min_units)!==Number(wantedGroup.quantity)||Number(group.max_units)!==Number(wantedGroup.quantity)||!Array.isArray(rows)||activeRows.length!==wantedGroup.options.length||repeatMismatch||limitMismatch)
        throw Error('A fixed deal component group failed read-back verification: '+(wantedGroup&&wantedGroup.display_name||index+1));
      const expectedCap=expectedRepeat===undefined?optionQuantityCap(group):(expectedRepeat?Number(expectedLimit):1);
      if(!Number.isSafeInteger(expectedCap)||expectedCap<1||expectedCap>Number(wantedGroup.quantity))throw Error('The expected per-choice quantity limit is invalid for '+wantedGroup.display_name+'.');
      const seen=new Set();
      wantedGroup.options.forEach(expectedOption=>{
        const row=activeRows.find(option=>option.product_variant_id===expectedOption.product_variant_id);
        if(!row||seen.has(row.product_variant_id))throw Error('A burger choice failed read-back verification: '+(wantedGroup.display_name||index+1));
        if(expectedOption.product_id&&row.product_id!==expectedOption.product_id)throw Error('A burger choice product identity failed read-back verification: '+(wantedGroup.display_name||index+1));
        seen.add(row.product_variant_id);expectedById.set(row.id,{row,cap:expectedCap});expectedCount++;
      });
    });
    const mappings=Array.isArray(variantDoc.allowed_options)?variantDoc.allowed_options.filter(item=>item.is_active===true):[];
    if(mappings.length!==expectedCount)throw Error('The saved deal did not return the complete active INCLUDED mapping set.');
    for(const mapping of mappings){
      const linked=expectedById.get(mapping.component_option_id);
      if(!linked||mapping.product_variant_id!==linked.row.product_variant_id||mapping.pricing_treatment!=='INCLUDED'||Number(mapping.unit_surcharge)!==0||Number(mapping.max_quantity_per_deal)!==linked.cap)
        throw Error('A saved deal component choice mapping is not active, included and within its repeat limit.');
    }
    const assignments=(detail.schedule_assignments||[]).filter(item=>item.is_active===true&&item.branch_id===null);
    if(expected.scheduleId){
      if(assignments.length!==1||assignments[0].schedule_set_id!==expected.scheduleId)throw Error('The deal availability schedule assignment could not be verified.');
    }else if(assignments.length)throw Error('An unexpected active global schedule assignment remains on this deal.');
    return true;
  }
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cash=v=>v==null?'No standalone price':'Rs. '+Number(v).toLocaleString('en-PK',{maximumFractionDigits:2});
  function assertDealIdentity(detail,expectedDealId,expectedTitle){
    const deal=detail&&detail.deal;
    if(!deal||!deal.id||!expectedDealId||deal.id!==expectedDealId)throw Error('The deal detail response did not match the selected deal ID.');
    if(expectedTitle&&deal.title!==expectedTitle)throw Error('The selected deal title did not match the deal card.');
    return true;
  }
  function eligibleChoiceProducts(products,options={}){
    const rows=Array.isArray(products)?products:[];
    const standaloneOnly=options.standaloneOnly===true,categoryId=options.categoryId||null;
    return rows.filter(product=>product&&product.is_active===true&&
      (!categoryId||product.category_id===categoryId)&&Array.isArray(product.variants)&&
      product.variants.some(variant=>variant&&variant.is_active===true&&
        (!standaloneOnly||variant.is_standalone_sellable===true)));
  }
  function checkbox(name,label,checked){return '<label class="fcv3-check"><input type="checkbox" name="'+name+'" data-field="'+name+'"'+(checked?' checked':'')+'> '+label+'</label>';}
  function createWorkspace(){
    let el=null,request=null;
    const s={loading:false,saving:false,mediaBusy:false,mediaError:null,mutationCount:0,lastMutationRevision:null,initialBaselineCheckComplete:false,pendingMedia:[],dealRecord:null,error:null,notice:null,revision:null,publishedRevision:null,publicationNumber:null,categories:[],subcategories:[],products:[],drinkOptions:[],branchData:null,modifierGroups:[],modifierAssignments:[],modifierProduct:null,modifierContextRevision:null,collections:[],deals:[],schedules:[],editor:null,editorLoadingDealId:null,branchLoadingProductId:null,components:[],detail:null,partial:null,importProgress:null,page:'products',search:'',pages:{modifierGroups:{hasMore:false,cursor:null},categories:{hasMore:false,cursor:null},subcategories:{hasMore:false,cursor:null},products:{hasMore:false,cursor:null},collections:{hasMore:false,cursor:null},deals:{}}};
    async function read(action,args){const r=await request(action,args||{},false);if(!isObj(r)||r.ok===false)throw Error('Catalog read failed.');if(Number.isSafeInteger(r.draft_revision))s.revision=r.draft_revision;return r;}
    async function readPage(action,args){
      const r=await request(action,args||{},false);
      if(!isObj(r)||r.ok===false||!Array.isArray(r.items))throw Error('Catalog page response is invalid.');
      if(!Number.isSafeInteger(r.draft_revision)||r.draft_revision<0)throw Error('Catalog page has no valid draft revision.');
      if(r.has_more===true&&(!r.next_cursor||typeof r.next_cursor!=='string'))throw Error('Catalog page cursor is invalid.');
      return r;
    }
    async function readAllPages(action,limit,expectedRevision){
      const items=[];let cursor=null,revision=expectedRevision,pageCount=0;
      do{
        const page=await readPage(action,{...(cursor?{after_id:cursor}:{}),limit});
        if(revision!==null&&page.draft_revision!==revision)throw Error('The catalog changed while related item settings were loading. Refresh and reopen the editor.');
        revision=page.draft_revision;items.push(...page.items);
        if(items.length>1000)throw Error('This catalog has more than 1,000 related settings; narrow the selection before continuing.');
        cursor=page.has_more===true?page.next_cursor:null;
        if(++pageCount>25)throw Error('Too many related catalog pages were returned. Refresh and try again.');
      }while(cursor);
      return {items,draft_revision:revision};
    }
    async function write(action,payload,requestOptions={}){s.lastMutationRevision=null;const r=await request(action,payload,true,requestOptions);if(!isObj(r)||r.ok===false)throw Error('Catalog save failed.');if(Number.isSafeInteger(r.draft_revision)){s.revision=r.draft_revision;s.lastMutationRevision=r.draft_revision;}s.mutationCount++;return r;}
    async function publishLatestRevision(options={}){
      const expectedRevision=Number.isSafeInteger(options.expectedRevision)?options.expectedRevision:s.lastMutationRevision;
      if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)
        throw Error('The current catalog revision could not be verified. No customer Website publication was attempted.');
      const requestOptions={expectedRevision,...(options.requestId?{requestId:options.requestId}:{})};
      const result=await request('catalog_publish',{},true,requestOptions);
      if(!isObj(result)||result.ok!==true||typeof result.request_id!=='string'||
         (options.requestId&&result.request_id!==options.requestId)||
         result.draft_revision!==expectedRevision||
         typeof result.publication_id!=='string'||
         !Number.isSafeInteger(result.publication_number)||result.publication_number<1||
         typeof result.snapshot_sha256!=='string'||!/^[0-9a-f]{64}$/.test(result.snapshot_sha256)||
         result.schema_version!==3)
        throw Error('The catalog publisher returned an incomplete or mismatched publication receipt. The existing customer Website publication has not been assumed to change.');
      s.publishedRevision=result.draft_revision;
      s.publicationNumber=result.publication_number;
      return result;
    }
    let mediaClient=null,mediaRecoveryStore=null,mediaUserId=null,getPendingMutation=null,createRequestId=null;
    const STORAGE_ONLY_MEDIA_STAGES=['uploading','uploaded','cleanup_required'];
    let mediaCleanupBusy=false,mediaCleanupTimer=null;
    const volatileMediaCleanupPaths=new Map();
    function retainVolatileCleanup(path){
      if(typeof path==='string'&&path)volatileMediaCleanupPaths.set(path,Date.now()+30000);
    }
    function allPendingMediaList(){return Array.isArray(s.pendingMedia)?s.pendingMedia:(s.pendingMedia?[s.pendingMedia]:[]);}
    function pendingMediaList(){return allPendingMediaList().filter(item=>item&&['linking','committed_unverified'].includes(item.stage));}
    function syncPendingMedia(){s.pendingMedia=mediaRecoveryStore?mediaRecoveryStore.readAll():[];return s.pendingMedia;}
    function writePendingMedia(record){mediaRecoveryStore.write(record);syncPendingMedia();return record;}
    function clearPendingMedia(path){mediaRecoveryStore.clear(path);syncPendingMedia();}
    function pendingMediaFor(kind,id){return pendingMediaList().find(item=>item&&item.kind===kind&&item.entity_id===id)||null;}
    function hasUnsafePendingMedia(){return pendingMediaList().length>0;}
    function scheduleMediaCleanupRetry(delayMs){
      if(mediaCleanupTimer!==null)clearTimeout(mediaCleanupTimer);
      mediaCleanupTimer=setTimeout(()=>{
        mediaCleanupTimer=null;
        processMediaCleanupQueue().catch(()=>{});
      },Math.max(1000,Number(delayMs)||1000));
    }
    async function processMediaCleanupQueue(){
      if(mediaCleanupBusy||!mediaClient||!mediaRecoveryStore)return;
      mediaCleanupBusy=true;
      let nextDelay=null;
      try{
        const persisted=mediaRecoveryStore.readCleanup();
        const tasks=[...new Map([...persisted,...Array.from(volatileMediaCleanupPaths,(entry)=>({path:entry[0],retry_at:entry[1]}))]
          .map(task=>[task.path,task])).values()];
        const now=Date.now();
        for(const task of tasks){
          if(task.retry_at>now){
            const delay=task.retry_at-now;
            nextDelay=nextDelay===null?delay:Math.min(nextDelay,delay);
            continue;
          }
          try{
            const stored=await mediaClient.info(task.path);
            if(stored)await mediaClient.remove(task.path);
            try{mediaRecoveryStore.clearCleanup(task.path);}catch{}
            volatileMediaCleanupPaths.delete(task.path);
          }catch{
            try{mediaRecoveryStore.scheduleCleanup(task.path,Date.now()+30000);}
            catch{retainVolatileCleanup(task.path);}
            nextDelay=nextDelay===null?30000:Math.min(nextDelay,30000);
          }
        }
        const remaining=mediaRecoveryStore.readCleanup();
        if(remaining.length){
          const delay=Math.min(...remaining.map(task=>Math.max(1000,task.retry_at-Date.now())));
          nextDelay=nextDelay===null?delay:Math.min(nextDelay,delay);
        }
      }catch{}
      finally{mediaCleanupBusy=false;}
      if(nextDelay!==null)scheduleMediaCleanupRetry(nextDelay);
    }
    async function releaseFailedStorageOnlyAttempt(pending,error){
      if(!pending||!pending.path||!mediaClient||!mediaRecoveryStore)return;
      pending.retired=true;
      if(error&&error.cleanupComplete===true){
        try{mediaRecoveryStore.clearCleanup(pending.path);}catch{}
        try{clearPendingMedia(pending.path);}catch{}
        return;
      }
      // Queue separately first, then release the active image slot immediately.
      try{mediaRecoveryStore.scheduleCleanup(pending.path,Date.now()+15000);}catch{}
      try{clearPendingMedia(pending.path);}catch{try{syncPendingMedia();}catch{}}
      try{
        const stored=await mediaClient.info(pending.path);
        if(stored)await mediaClient.remove(pending.path);
        try{mediaRecoveryStore.clearCleanup(pending.path);}catch{}
      }catch{
        try{mediaRecoveryStore.scheduleCleanup(pending.path,Date.now()+30000);}
        catch{retainVolatileCleanup(pending.path);}
        scheduleMediaCleanupRetry(30000);
      }
    }
    function mediaCurrent(kind,record){return record&&record.image_current_path||null;}
    function mediaPrevious(kind,record){return record&&record.image_previous_path||null;}
    function mediaExtension(path){const match=String(path||'').toLowerCase().match(/\.([a-z0-9]+)$/);return match?match[1]:null;}
    function mediaAction(kind){return kind==='categories'?WRITE.category:kind==='products'?WRITE.product:WRITE.deal;}
    function mediaPayload(kind,record,currentPath,previousPath){
      if(!record||!record.id)throw Error('Save this catalog item before managing its image.');
      if(kind==='categories')return {id:record.id,category_kind:record.category_kind,name_en:record.name_en,
        image_current_path:currentPath,image_previous_path:previousPath};
      if(kind==='deals')return {id:record.id,image_current_path:currentPath,image_previous_path:previousPath};
      return {id:record.id,image_current_path:currentPath,image_previous_path:previousPath,
        image_extension:mediaExtension(currentPath),image_previous_extension:mediaExtension(previousPath),
        image_published:!!currentPath};
    }
    function definiteMediaRejection(error){
      if(!error)return false;
      if(error.code==='CATALOG_REVISION_CONFLICT'||error.code==='CATALOG_IDEMPOTENCY_KEY_REUSED')return false;
      if(error.name==='CatalogCommandRejectedError'||error.name==='HttpApplicationError')return true;
      return error.name==='HttpRequestError'&&[400,403,404,413,415,422].includes(Number(error.status));
    }
    function mediaEditor(kind,record){
      if(!record||!record.id)
        return '<section class="fcv3-media-editor"><strong>Catalog image</strong><p>Save this item first. Then reopen it to upload an image.</p></section>';
      const current=mediaCurrent(kind,record),previous=mediaPrevious(kind,record);
      const currentUrl=mediaClient&&current?mediaClient.publicUrl(current):null;
      const previousUrl=mediaClient&&previous?mediaClient.publicUrl(previous):null;
      const unavailable=!mediaClient||!mediaRecoveryStore;
      const itemPending=pendingMediaFor(kind,record.id);
      const disabled=s.mediaBusy||s.saving||!!s.error||!!itemPending||hasUnsafePendingMedia()||unavailable;
      const disabledAttr=disabled?' disabled':'';
      return '<section class="fcv3-media-editor" data-media-editor data-kind="'+kind+'" data-id="'+esc(record.id)+'">'+
        '<div class="fcv3-media-heading"><div><strong>Catalog image</strong><small>Current image and retained backup</small></div>'+
        '<span class="fcv3-media-state">'+(current?'Image attached':'No image attached')+'</span></div>'+
        '<div class="fcv3-media-preview-grid">'+
        '<div class="fcv3-media-preview"><span>Current</span>'+(currentUrl?'<img src="'+esc(currentUrl)+'" alt="Current '+kind+' image" loading="lazy">':'<div class="fcv3-media-empty">No current image</div>')+
        '<small>'+esc(current?current.split('/').pop():'Not set')+'</small></div>'+
        '<div class="fcv3-media-preview"><span>Backup</span>'+(previousUrl?'<img src="'+esc(previousUrl)+'" alt="Backup '+kind+' image" loading="lazy">':'<div class="fcv3-media-empty">No backup image</div>')+
        '<small>'+esc(previous?previous.split('/').pop():'Not set')+'</small></div></div>'+
        '<div class="fcv3-media-actions"><label class="fcv3-media-upload"><span>'+(current?'Replace image':'Upload image')+'</span>'+
        '<input type="file" accept="image/jpeg,image/png,image/webp" data-media-upload data-kind="'+kind+'" data-id="'+esc(record.id)+'"'+disabledAttr+'></label>'+
        '<div class="fcv3-media-reference-actions">'+
        (previous?'<button type="button" class="fcv3-button" data-media-action="restore" data-kind="'+kind+'" data-id="'+esc(record.id)+'"'+disabledAttr+'>Restore backup</button>':'')+
        (current?'<button type="button" class="fcv3-button fcv3-danger" data-media-action="remove" data-kind="'+kind+'" data-id="'+esc(record.id)+'"'+disabledAttr+'>Remove image</button>':'')+
        '</div></div>'+
        (unavailable?'<small class="fcv3-media-footnote">Secure image service is unavailable. Refresh the catalog and try again.</small>':'')+
        '<small class="fcv3-media-footnote">JPG, PNG or WebP · maximum 5 MB. Uploads use a new, unique Storage path; the previous image is retained as a backup.</small>'+
        (kind==='categories'?'<small class="fcv3-media-footnote">Category artwork is stored in the catalog. The current customer Website template may not display it yet.</small>':'')+
        '</section>';
    }
    function currentMediaRecord(kind,id){
      if(kind==='products')return s.products.find(item=>item&&item.id===id)||null;
      if(kind==='categories')return s.categories.find(item=>item&&item.id===id)||null;
      if(kind==='deals')return (s.dealRecord&&s.dealRecord.id===id?s.dealRecord:s.deals.find(item=>item&&item.id===id))||null;
      return null;
    }
    function syncMediaRecord(kind,id,record){
      const target=kind==='products'?s.products:kind==='categories'?s.categories:s.deals;
      const found=target.find(item=>item&&item.id===id);
      if(found)Object.assign(found,{image_current_path:record.image_current_path||null,image_previous_path:record.image_previous_path||null,
        ...(kind==='products'?{image_extension:record.image_extension||null,image_previous_extension:record.image_previous_extension||null,image_published:record.image_published===true}:{})});
      if(kind==='products'&&s.editor&&s.editor.type==='product'&&s.editor.product&&s.editor.product.id===id)
        Object.assign(s.editor.product,{image_current_path:record.image_current_path||null,image_previous_path:record.image_previous_path||null,
          image_extension:record.image_extension||null,image_previous_extension:record.image_previous_extension||null,image_published:record.image_published===true});
      if(kind==='categories'&&s.editor&&s.editor.type==='category'&&s.editor.category&&s.editor.category.id===id)
        Object.assign(s.editor.category,{image_current_path:record.image_current_path||null,image_previous_path:record.image_previous_path||null});
      if(kind==='deals')s.dealRecord=record;
    }
    function mediaRecordMatchesPending(pending,record){
      if(!pending||!record||record.id!==pending.entity_id||
         record.image_current_path!==(pending.payload.image_current_path||null)||
         record.image_previous_path!==(pending.payload.image_previous_path||null))return false;
      if(pending.kind==='products')return record.image_extension===(pending.payload.image_extension||null)&&
        record.image_previous_extension===(pending.payload.image_previous_extension||null)&&
        record.image_published===pending.payload.image_published;
      return true;
    }
    async function verifyMediaRecord(kind,id,result,expectedCurrent,expectedPrevious){
      let record=null;
      if(kind==='deals'){
        const detail=await read(READ.dealDetail,{deal_id:id});
        record=detail&&detail.deal;
      }else if(kind==='products')record=result&&result.record&&result.record.product;
      else record=result&&result.record;
      if(!record||record.id!==id||record.image_current_path!==(expectedCurrent||null)||record.image_previous_path!==(expectedPrevious||null))
        throw Error('The image metadata save returned, but its exact current/backup paths could not be verified. Keep the uploaded image; do not upload another image or delete this object.');
      if(kind==='products'&&(record.image_extension!==(mediaExtension(expectedCurrent)||null)||
          record.image_previous_extension!==(mediaExtension(expectedPrevious)||null)||record.image_published!==!!expectedCurrent))
        throw Error('The product image metadata did not pass its complete read-back verification. The uploaded object has been retained.');
      syncMediaRecord(kind,id,record);
      if(Number.isSafeInteger(s.revision))s.editorRevision=s.revision;
      return record;
    }
    async function ensurePendingMediaDraftRevision(pending){
      if(Number.isSafeInteger(pending.draft_revision)&&pending.draft_revision>=0)return pending.draft_revision;
      if(!UUID_RE.test(String(pending.catalog_request_id||''))||
         !Number.isSafeInteger(pending.catalog_expected_revision)||pending.catalog_expected_revision<0)
        throw Error('The exact draft revision for this image save is unavailable. The image was retained, but no Website publication was attempted.');
      const result=await write(pending.action,pending.payload,{
        requestId:pending.catalog_request_id,
        expectedRevision:pending.catalog_expected_revision
      });
      if(!Number.isSafeInteger(result.draft_revision)||result.draft_revision<0)
        throw Error('The idempotent image metadata save did not return its exact draft revision. No Website publication was attempted.');
      pending.draft_revision=result.draft_revision;
      pending.stage='committed_unverified';
      writePendingMedia(pending);
      return pending.draft_revision;
    }
    async function publishApprovedInitialBaseline(){
      if(s.initialBaselineCheckComplete)return null;
      s.initialBaselineCheckComplete=true;
      const history=await read(READ.publicationHistory,{after_number:null,limit:5});
      const decision=decideInitialBaselinePublication(history,s.revision);
      if(decision.kind==='already-published'){
        s.publishedRevision=decision.draftRevision;
        s.publicationNumber=decision.publicationNumber;
        return null;
      }
      if(decision.kind!=='publish'){
        const reasons={
          'invalid-history':'The initial Website publication check could not be verified.',
          'current-publication-ambiguous':'More than one or no current Website publication was found. Nothing was published.',
          'live-publication-changed':'The live Website publication no longer matches the approved starting point. Nothing was published.',
          'draft-revision-changed':'The saved draft is no longer exactly revision 122. Nothing was published.'
        };
        s.notice=(reasons[decision.kind]||'The approved initial Website publication was not attempted.')+' Automatic publishing remains active for later successful Saves.';
        render();
        return null;
      }
      if(hasUnsafePendingMedia()||(getPendingMutation&&getPendingMutation())){
        s.notice='The approved initial Website publication was held because another catalog or image operation needs reconciliation. Resolve that pending operation first.';
        render();
        return null;
      }
      const publication=await publishLatestRevision({
        expectedRevision:decision.expectedRevision,
        requestId:decision.requestId
      });
      s.notice='The approved initial catalog is now live on the customer Website (publication #'+publication.publication_number+', revision 122). Automatic publishing is active for later successful Saves.';
      render();
      return publication;
    }
    async function publishPendingMedia(pending){
      if(!pending||!mediaRecoveryStore)throw Error('The pending image publication could not be verified.');
      if(pending.stage==='published')return null;
      if(!pending.publish_request_id){
        if(typeof createRequestId!=='function')throw Error('A safe publication request ID could not be created.');
        const exactRevision=await ensurePendingMediaDraftRevision(pending);
        if(!Number.isSafeInteger(exactRevision)||exactRevision<0)
          throw Error('The exact draft revision for this image save is unavailable. The saved image was retained, but no Website publication was attempted.');
        pending.publish_request_id=createRequestId();
        pending.publish_expected_revision=exactRevision;
        pending.draft_revision=exactRevision;
        writePendingMedia(pending);
      }
      try{
        const publication=await publishLatestRevision({
          requestId:pending.publish_request_id,
          expectedRevision:pending.publish_expected_revision
        });
        pending.stage='published';
        pending.published_revision=publication.draft_revision;
        pending.publication_number=publication.publication_number;
        writePendingMedia(pending);
        return publication;
      }catch(error){
        if(error&&['CATALOG_PUBLISH_VALIDATION_FAILED','CATALOG_REVISION_CONFLICT'].includes(error.code)){
          delete pending.publish_request_id;
          delete pending.publish_expected_revision;
          writePendingMedia(pending);
        }
        throw error;
      }
    }
    async function finishPendingMedia(pending){
      if(!mediaClient||!mediaRecoveryStore)throw Error('The secure image service is unavailable. No catalog image reference was changed.');
      const stored=await mediaClient.info(pending.path);
      if(!stored)throw Error('The uploaded image is not yet visible in Storage. Its recovery record has been kept; retry that exact image later.');
      if(stored.size!==pending.size||stored.mimeType!==pending.mimeType)
        throw Error('The stored image does not match its recovery record. Its object has not been linked.');
      if(!pending.catalog_request_id){
        const latest=currentMediaRecord(pending.kind,pending.entity_id);
        if(!latest)throw Error('The selected catalog item is no longer available. The uploaded image remains saved for reconciliation.');
        // Refresh non-image fields before creating the idempotent metadata request.
        // Other catalog edits may have succeeded while this Storage upload was waiting.
        pending.payload=mediaPayload(pending.kind,latest,pending.path,pending.payload.image_previous_path||null);
        if(typeof createRequestId!=='function')throw Error('A safe image catalog request ID could not be created.');
        pending.catalog_request_id=createRequestId();
        pending.catalog_expected_revision=s.revision;
      }
      if(!Number.isSafeInteger(pending.catalog_expected_revision)||pending.catalog_expected_revision<0)
        throw Error('The exact draft revision for this image save is unavailable. The uploaded image was retained and not linked.');
      pending.stage='linking';writePendingMedia(pending);render();
      let result;
      // Set this only after the fail-closed marker is durably persisted and
      // immediately before dispatching the catalog command. A local persistence
      // failure before this line is still a Storage-only failure and is disposable.
      pending.catalogWriteStarted=true;
      try{result=await write(pending.action,pending.payload,{
        requestId:pending.catalog_request_id,
        expectedRevision:pending.catalog_expected_revision
      });}
      catch(error){
        if(definiteMediaRejection(error))
          await releaseFailedStorageOnlyAttempt(pending,error);
        throw error;
      }
      pending.stage='committed_unverified';
      if(Number.isSafeInteger(result.draft_revision))pending.draft_revision=result.draft_revision;
      else delete pending.draft_revision;
      try{writePendingMedia(pending);}catch{ /* Keep the linking marker fail-closed if browser storage is unavailable. */ }
      await verifyMediaRecord(pending.kind,pending.entity_id,result,pending.path,pending.payload.image_previous_path||null);
      const publication=await publishPendingMedia(pending);
      clearPendingMedia(pending.path);s.mediaError=null;
      s.notice='Image uploaded, verified and published to the customer Website (publication #'+(publication?publication.publication_number:pending.publication_number)+'). The previous image remains as the restore point; older Storage objects are retained.';
      return true;
    }
    async function uploadMedia(kind,id,file){
      if(!mediaClient||!mediaRecoveryStore)throw Error('Secure catalog image management is not configured.');
      if(s.error)throw Error('Catalog data is not verified. Refresh successfully before uploading an image.');
      if(getPendingMutation&&getPendingMutation())throw Error('A previous catalog save is awaiting reconciliation. Resolve that exact catalog save before uploading an image.');
      if(s.mediaBusy)throw Error('Another catalog image operation is already running.');
      const record=currentMediaRecord(kind,id);
      if(!record)throw Error('Refresh and reopen this catalog item before changing its image.');
      if(pendingMediaList().some(item=>item.kind===kind&&item.entity_id===id))
        throw Error('This item has an image-reference change that may already have reached the catalog. Verify that exact change before replacing its image.');
      if(hasUnsafePendingMedia())
        throw Error('Another image-reference update may already have reached the catalog. Verify that exact catalog change before starting another image change.');
      s.mediaBusy=true;s.mediaError=null;s.notice=null;render();
      let pending=null;
      try{
        // Retire an old pre-release Storage-only record without making the
        // operator retry or reconcile it. Only catalog-write uncertainty survives.
        const stale=syncPendingMedia().filter(item=>item.kind===kind&&item.entity_id===id&&STORAGE_ONLY_MEDIA_STAGES.includes(item.stage));
        for(const old of stale)await releaseFailedStorageOnlyAttempt(old,null);
        const plan=await mediaClient.prepareUpload(kind,id,file);
        const current=mediaCurrent(kind,record),backup=current||mediaPrevious(kind,record);
        const payload=mediaPayload(kind,record,plan.path,backup);
        pending={version:1,user_id:mediaUserId,kind,entity_id:id,path:plan.path,extension:plan.extension,
          mimeType:plan.mimeType,size:plan.size,fingerprint:plan.fingerprint,action:mediaAction(kind),payload,stage:'uploading',created_at:Date.now()};
        writePendingMedia(pending);render();
        await mediaClient.uploadPrepared(plan,file);
        pending.stage='uploaded';writePendingMedia(pending);
        await finishPendingMedia(pending);
      }catch(error){
        if(pending&&!pending.retired){
          let saved=null;
          try{saved=syncPendingMedia().find(item=>item.path===pending.path)||null;}catch{}
          const state=saved||pending;
          const catalogWriteStarted=pending.catalogWriteStarted===true;
          if(STORAGE_ONLY_MEDIA_STAGES.includes(state.stage)||
             (state.stage==='linking'&&(!catalogWriteStarted||definiteMediaRejection(error)))){
            await releaseFailedStorageOnlyAttempt(state,error);
          }else{
            try{syncPendingMedia();}catch{}
          }
        }
        s.mediaError=error&&error.message||'Image upload failed.';
        throw error;
      }finally{s.mediaBusy=false;render();}
    }
    async function recoverPendingMedia(path){
      if(!mediaClient||!mediaRecoveryStore)throw Error('Secure catalog image management is not configured.');
      if(s.mediaBusy)throw Error('Another catalog image operation is already running.');
      const records=syncPendingMedia();
      const pending=path?records.find(item=>item.path===path):records[0];
      if(!pending)throw Error('That pending image recovery item is no longer in the queue. Refresh the Menu and try again.');
      if(pending.user_id!==mediaUserId)throw Error('This pending image belongs to another signed-in account.');
      s.mediaBusy=true;s.mediaError=null;render();
      try{
        if(pending.stage==='cleanup_required'){
          await mediaClient.remove(pending.path);clearPendingMedia(pending.path);
          s.notice='The rejected upload was safely removed. No catalog image reference was changed.';
          return;
        }
        await refresh();
        if(s.error)throw Error('Catalog data could not be refreshed. The image was retained and no metadata retry or cleanup was attempted.');
        const latest=currentMediaRecord(pending.kind,pending.entity_id);
        if((pending.stage==='linking'||pending.stage==='committed_unverified'||pending.stage==='published')&&mediaRecordMatchesPending(pending,latest)){
          const publication=pending.stage==='published'?null:await publishPendingMedia(pending);
          clearPendingMedia(pending.path);s.mediaError=null;
          s.notice='The image change was verified and published to the customer Website'+(publication?' (publication #'+publication.publication_number+')':pending.publication_number?' (publication #'+pending.publication_number+')':'')+'. No duplicate catalog metadata update was sent.';
          return;
        }
        if(pending.stage==='committed_unverified'){
          throw Error('The catalog command returned success, but the current draft does not match the confirmed image metadata. No retry or object deletion was attempted; inspect this exact item before continuing.');
        }
        if(pending.stage==='linking'){
          const existing=getPendingMutation?getPendingMutation():null;
          if(!existing){
            pending.stage='committed_unverified';writePendingMedia(pending);
            throw Error('No matching idempotency record remains for this uncertain metadata write. The image was retained; no new request ID, retry or deletion was attempted.');
          }
          if(existing.action!==pending.action||JSON.stringify(existing.payload)!==JSON.stringify(pending.payload)){
            throw Error('A different catalog mutation is pending. The image was retained and no second mutation was sent.');
          }
        }
        const stored=await mediaClient.info(pending.path);
        if(!stored){
          syncPendingMedia();
          if(pending.stage==='uploading')
            throw Error('The image is not in Storage yet. Use Retry this image and select the exact original file; other Menu items remain editable.');
          throw Error('Storage has not confirmed this upload yet. The recovery record remains; no catalog write or deletion was attempted.');
        }
        if(stored.size!==pending.size||stored.mimeType!==pending.mimeType)
          throw Error('The pending object does not match its recorded size and MIME type. It was not linked or deleted.');
        pending.stage='uploaded';writePendingMedia(pending);
        await finishPendingMedia(pending);
      }catch(error){s.mediaError=error&&error.message||'Image recovery failed.';syncPendingMedia();throw error;}
      finally{s.mediaBusy=false;render();}
    }
    async function changeMediaReference(kind,id,mode){
      if(s.error)throw Error('Catalog data is not verified. Refresh successfully before changing an image reference.');
      if(pendingMediaFor(kind,id)||hasUnsafePendingMedia())throw Error('This item already has a pending image operation, or another image metadata update needs reconciliation. Other catalog items remain available.');
      if(getPendingMutation&&getPendingMutation())throw Error('A previous catalog save is awaiting reconciliation. Resolve that exact save before changing an image reference.');
      if(s.mediaBusy)throw Error('Another catalog image operation is already running.');
      const record=currentMediaRecord(kind,id);
      if(!record)throw Error('Refresh and reopen this catalog item before changing its image.');
      const current=mediaCurrent(kind,record),previous=mediaPrevious(kind,record);
      if(mode==='restore'&&!previous)throw Error('No backup image is available.');
      if(mode==='remove'&&!current)throw Error('There is no current image to remove.');
      const nextCurrent=mode==='restore'?previous:null;
      const nextPrevious=mode==='restore'?current:previous;
      s.mediaBusy=true;s.mediaError=null;s.notice=null;render();
      try{
        const payload=mediaPayload(kind,record,nextCurrent,nextPrevious);
        const result=await write(mediaAction(kind),payload);
        await verifyMediaRecord(kind,id,result,nextCurrent,nextPrevious);
        const publication=await publishLatestRevision();
        s.notice=(mode==='restore'?'Backup restored':'Current image reference removed')+' and published to the customer Website (publication #'+publication.publication_number+'). The previous image remains available as a backup. No Storage object was deleted.';
      }finally{s.mediaBusy=false;render();}
    }
    async function inspectPendingMedia(reconciliation){
      if(!mediaRecoveryStore)return;
      const records=syncPendingMedia(),notices=[];
      for(const pending of records){
        if(pending.user_id!==mediaUserId)throw Error('A pending image operation belongs to another account.');
        if(STORAGE_ONLY_MEDIA_STAGES.includes(pending.stage)){
          await releaseFailedStorageOnlyAttempt(pending,null);
          continue;
        }
        if(reconciliation&&reconciliation.action===pending.action&&
           JSON.stringify(reconciliation.payload)===JSON.stringify(pending.payload)){
          const record=pending.kind==='products'?reconciliation.result&&reconciliation.result.record&&reconciliation.result.record.product:
            pending.kind==='categories'?reconciliation.result&&reconciliation.result.record:
            reconciliation.result&&reconciliation.result.record&&reconciliation.result.record.deal;
          if(mediaRecordMatchesPending(pending,record)){
            const publication=pending.stage==='published'?null:await publishPendingMedia(pending);
            clearPendingMedia(pending.path);
            notices.push('A previous image save was safely verified and published'+(publication?' (publication #'+publication.publication_number+')':'.'));
            continue;
          }
        }
        if((pending.stage==='linking'||pending.stage==='committed_unverified'||pending.stage==='published')&&
           mediaRecordMatchesPending(pending,currentMediaRecord(pending.kind,pending.entity_id))){
          const publication=pending.stage==='published'?null:await publishPendingMedia(pending);
          clearPendingMedia(pending.path);
          notices.push('A previous image save was verified and published'+(publication?' (publication #'+publication.publication_number+')':pending.publication_number?' (publication #'+pending.publication_number+')':'.'));
          continue;
        }
        if(pending.stage==='published'){
          clearPendingMedia(pending.path);
          continue;
        }
        if(pending.stage==='linking'){
          const existing=getPendingMutation?getPendingMutation():null;
          if(!existing||existing.action!==pending.action||JSON.stringify(existing.payload)!==JSON.stringify(pending.payload)){
            pending.stage='committed_unverified';writePendingMedia(pending);
            s.mediaError='An image metadata save may already have reached the database, but its matching idempotency record is unavailable. That exact catalog change is held for verification; failed Storage-only attempts never require user reconciliation.';
          }
        }
      }
      syncPendingMedia();
      await processMediaCleanupQueue();
      if(notices.length)s.notice=notices.join(' ');
      render();
    }
    async function refresh(){
      if(!el)return;
      s.loading=true;s.error=null;render();
      try{
        const wantsProducts=s.page==='products'||s.page==='deals'||s.page==='modifiers';
        const wantsDeals=s.page==='deals';
        const wantsModifiers=s.page==='modifiers'||wantsProducts;
        const [cats,subs,prods,mods,cols,schedules,drinks]=await Promise.all([
          readPage(READ.categories,{limit:100}),
          readPage(READ.subcategories,{limit:100}),
          wantsProducts?readPage(READ.products,{limit:50}):Promise.resolve(null),
          wantsModifiers?readPage(READ.modifierGroups,{limit:50}):Promise.resolve(null),
          wantsDeals?readPage(READ.collections,{limit:50}):Promise.resolve(null),
          wantsDeals?readPage(READ.schedules,{limit:50}):Promise.resolve(null),
          wantsProducts?readAllPages(READ.drinkOptions,50,null):Promise.resolve(null)
        ]);
        const baseRevision=cats.draft_revision;
        const related=[subs,prods,mods,cols,schedules,drinks].filter(Boolean);
        if(related.some(x=>x.draft_revision!==baseRevision))
          throw Error('The draft changed while the catalog was loading. Refresh to load one consistent revision.');
        s.categories=cats.items;s.subcategories=subs.items;
        s.products=prods?prods.items:[];
        s.drinkOptions=drinks?drinks.items:[];
        s.modifierGroups=mods?mods.items:[];
        s.modifierAssignments=[];
        s.modifierProduct=null;
        s.modifierContextRevision=mods?baseRevision:null;
        s.collections=cols?cols.items:[];
        s.schedules=schedules?schedules.items:[];
        s.deals=[];
        s.pages={
          modifierGroups:{hasMore:mods?mods.has_more===true:false,cursor:mods?mods.next_cursor||null:null},
          categories:{hasMore:cats.has_more===true,cursor:cats.next_cursor||null},
          subcategories:{hasMore:subs.has_more===true,cursor:subs.next_cursor||null},
          products:{hasMore:prods?prods.has_more===true:false,cursor:prods?prods.next_cursor||null:null},
          collections:{hasMore:cols?cols.has_more===true:false,cursor:cols?cols.next_cursor||null:null},
          deals:{}
        };
        if(wantsDeals){
          const collections=cols.items;
          const lists=await Promise.all(collections.map(x=>readPage(READ.deals,{collection_id:x.id,limit:50})));
          if(lists.some(x=>x.draft_revision!==baseRevision))
            throw Error('The draft changed while deal lists were loading. Refresh to load one consistent revision.');
          s.deals=lists.flatMap(x=>x.items);
          lists.forEach((x,index)=>{s.pages.deals[collections[index].id]={hasMore:x.has_more===true,cursor:x.next_cursor||null};});
        }
        s.revision=baseRevision;
      }catch(e){s.error=e.message||'Unable to load catalog draft.';}
      finally{s.loading=false;render();}
    }
    async function loadMore(kind,collectionId){
      const page=kind==='deals'?s.pages.deals[collectionId]:s.pages[kind];
      if(!page||page.hasMore!==true||!page.cursor)throw Error('No next page is available for this catalog list.');
      const revision=s.revision;
      const action=kind==='modifierGroups'?READ.modifierGroups:kind==='categories'?READ.categories:kind==='subcategories'?READ.subcategories:kind==='products'?READ.products:kind==='collections'?READ.collections:READ.deals;
      const args={after_id:page.cursor,limit:kind==='categories'||kind==='subcategories'?100:50};
      if(kind==='deals')args.collection_id=collectionId;
      const result=await readPage(action,args);
      if(result.draft_revision!==revision){
        await refresh();
        throw Error('The draft changed while loading another page. Catalog lists were refreshed; review them before editing.');
      }
      const added=kind==='collections'?result.items.filter(c=>c&&c.id):[];
      const lists=kind==='collections'?await Promise.all(added.map(c=>readPage(READ.deals,{collection_id:c.id,limit:50}))):[];
      if(lists.some(x=>x.draft_revision!==revision)){
        await refresh();
        throw Error('The draft changed while loading newly discovered deal collections. Catalog lists were refreshed.');
      }
      const target=kind==='modifierGroups'?s.modifierGroups:kind==='categories'?s.categories:kind==='subcategories'?s.subcategories:kind==='products'?s.products:kind==='collections'?s.collections:s.deals;
      const seen=new Set(target.map(item=>item.id));
      for(const item of result.items)if(item&&item.id&&!seen.has(item.id)){target.push(item);seen.add(item.id);}
      page.hasMore=result.has_more===true;page.cursor=result.next_cursor||null;
      if(kind==='collections'){
        const knownDeals=new Set(s.deals.map(d=>d.id));
        lists.forEach((list,index)=>{
          for(const deal of list.items)if(deal&&deal.id&&!knownDeals.has(deal.id)){s.deals.push(deal);knownDeals.add(deal.id);}
          s.pages.deals[added[index].id]={hasMore:list.has_more===true,cursor:list.next_cursor||null};
        });
      }
      render();
    }
        function categoryLabel(id){return s.categories.find(c=>c.id===id)?.name_en||'Unknown category';}
    function variantRows(product,kind='STANDARD'){
      const defaults={size_key:'REGULAR',size_label:kind==='DRINK'?'Regular size':kind==='SHAKE'?'Regular shake':'Regular',
        price:'',variant_kind:(kind==='DRINK'||kind==='SHAKE')?'volume':'standard',
        pack_quantity:null,pack_unit:null,is_standalone_sellable:true,is_active:true,is_available:true};
      const rows=product&&Array.isArray(product.variants)&&product.variants.length?product.variants:[defaults];
      return rows.map(v=>{
        const option=s.drinkOptions.find(item=>item&&item.product_variant_id===v.id)||null;
        const isDrink=kind==='DRINK'||kind==='SHAKE';
        const drinkBlock=isDrink?'<div class="fcv3-drink-option"><strong>Drink size details</strong>'+
          '<div class="fcv3-form-grid"><label>Customer-facing size<input data-field="drink_display_name" maxlength="80" value="'+esc(option&&option.display_name||v.size_label)+'" required></label>'+
          '<label>Urdu size<input data-field="drink_display_name_ur" maxlength="80" value="'+esc(option&&option.display_name_ur)+'"></label>'+
          '<label>Volume key (internal)<input data-field="drink_volume_key" maxlength="32" value="'+esc(option&&option.volume_key||v.size_key)+'" required></label>'+
          '<label>Volume in millilitres<input data-field="drink_volume_ml" type="number" min="1" step="1" value="'+esc(option&&option.volume_ml)+'" placeholder="e.g. 1000"></label></div>'+
          '<label class="fcv3-check"><input type="checkbox" data-field="drink_option_active"'+((!option||option.is_active!==false)?' checked':'')+'> Offer this size</label>'+
          (option&&option.id?'<input type="hidden" data-field="drink_option_id" value="'+esc(option.id)+'">':'')+
          '<small>The sale price is configured above on this exact variant. Volume metadata never changes its price.</small></div>':'';
        return '<article class="fcv3-variant-row" data-variant-row>'+
          (v.id?'<input type="hidden" data-field="id" value="'+esc(v.id)+'">':'')+
          '<input type="hidden" data-field="size_key" value="'+esc(v.size_key||'REGULAR')+'">'+
          '<div class="fcv3-variant-grid">'+
          '<label>Customer-facing option name<input data-field="size_label" maxlength="80" required value="'+esc(v.size_label||'Regular')+'" placeholder="e.g. Small, Large, Single"></label>'+
          '<label>Option type<select data-field="variant_kind">'+[['standard','Standard'],['portion','Portion'],['flavour','Flavour'],['pack','Pack'],['volume','Volume / drink size']].map(([k,label])=>'<option value="'+k+'"'+((v.variant_kind||'standard')===k?' selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
          '<label>Price (PKR)<input data-field="price" type="number" min="0" step="0.01" value="'+(v.price==null?'':esc(v.price))+'" placeholder="'+(v.is_standalone_sellable===false?'Optional (deal-only)':'Enter price')+'" '+(v.is_standalone_sellable===false?'':'required')+'></label>'+
          '<label>Pack quantity<input data-field="pack_quantity" type="number" min="1" step="1" value="'+esc(v.pack_quantity)+'" '+(v.variant_kind==='pack'?'':'disabled')+'></label>'+
          '<label>Pack unit<input data-field="pack_unit" maxlength="24" value="'+esc(v.pack_unit)+'" '+(v.variant_kind==='pack'?'':'disabled')+'></label>'+
          '</div>'+drinkBlock+
          '<div class="fcv3-checks">'+checkbox('standalone','Can be sold by itself',v.is_standalone_sellable!==false)+
          checkbox('variant_active','Active',v.is_active!==false)+checkbox('variant_available','Available',v.is_available!==false)+
          (rows.length>1?'<button type="button" class="fcv3-button fcv3-danger" data-action="variant-toggle" data-active="'+(v.is_active!==false?'true':'false')+'">'+(v.is_active===false?'Restore option':'Archive option')+'</button>':'')+'</div></article>';
      }).join('');
    }
    function productModifierSelector(product){
      const eligible=s.modifierGroups.filter(group=>group&&group.is_active===true&&group.standalone_only===true);
      const selected=new Set(product&&Array.isArray(product.modifier_group_ids)?product.modifier_group_ids:[]);
      const unavailable=s.editor&&s.editor.modifierSetupAvailable===false;
      return '<section class="fcv3-wizard-section"><div class="fcv3-wizard-step-title"><span>4</span><div><h4>Extras, toppings and sauces</h4><p>Does this item allow optional add-ons or required choices?</p></div></div>'+
        '<div class="fcv3-guidance"><strong>Reusable modifier groups</strong><p>Choose existing groups to attach to this product. Their option rules and prices stay reusable and can differ by exact product variant.</p></div>'+
        '<div class="fcv3-product-modifier-list">'+(unavailable?'<p class="fcv3-warning">Saved product modifiers could not be verified. Reopen after refreshing; this editor cannot save while existing modifier assignments are unknown.</p>':(eligible.length?eligible.map(group=>'<label class="fcv3-product-modifier-choice"><input type="checkbox" data-product-modifier value="'+esc(group.id)+'"'+(selected.has(group.id)?' checked':'')+'><span><strong>'+esc(group.name_en)+'</strong><small>'+esc(group.selection_mode.replaceAll('_',' ').toLowerCase())+' · '+(group.modifiers||[]).filter(x=>x.is_active).length+' active options</small></span></label>').join(''):'<p class="fcv3-empty">No reusable modifier groups exist yet. Create Toppings, Sauces or Extras in the Extras, Toppings & Sauces section, then return here to attach them.</p>'))+'</div></section>';
    }
    function productScheduleSection(schedule){
      const value=schedule||{enabled:false,weekly_windows:[],one_off_windows:[]};
      const weekly=Array.isArray(value.weekly_windows)?value.weekly_windows:[];
      const oneOff=Array.isArray(value.one_off_windows)?value.one_off_windows:[];
      const scheduleUnavailable=value.available===false;
      return '<section class="fcv3-wizard-section"><div class="fcv3-wizard-step-title"><span>5</span><div><h4>When can this item be ordered?</h4><p>Use this for limited-time products, lunch specials or scheduled availability.</p></div></div>'+
        (scheduleUnavailable?'<p class="fcv3-warning">Saved time availability could not be verified. This section is locked so an existing schedule is not accidentally removed.</p>':'')+
        '<label class="fcv3-schedule-enable"><input type="checkbox" name="product_schedule_enabled"'+(value.enabled?' checked':'')+(scheduleUnavailable?' disabled':'')+'> Make this item available only during selected times</label>'+
        '<div class="fcv3-schedule-content" data-product-schedule-content'+(value.enabled?'':' hidden')+'><fieldset class="fcv3-schedule-fields"'+(scheduleUnavailable?' disabled':'')+'>'+
        '<div class="fcv3-guidance"><strong>Weekly schedule</strong><p>Select the days and hours this product is available. Leave it off for normal all-day availability.</p></div>'+
        '<div class="fcv3-schedule-windows" data-schedule-windows>'+weekly.map(scheduleWeeklyRow).join('')+'</div>'+
        '<div class="fcv3-schedule-actions"><button type="button" class="fcv3-button" data-action="schedule-window-add">+ Add weekly period</button><button type="button" class="fcv3-button" data-action="schedule-oneoff-add">+ Add one-time period</button></div>'+
        '<div class="fcv3-schedule-oneoffs" data-schedule-oneoffs>'+oneOff.map(scheduleOneOffRow).join('')+'</div>'+
        (value.id?'<p class="fcv3-schedule-note">This product has an existing global schedule. Changes create a separate schedule for this product; other products and deals are not affected.</p>':'<p class="fcv3-schedule-note">Times use the restaurant schedule timezone. In this setup, that is Asia/Karachi.</p>')+
        '</fieldset></div></section>';
    }
    function productForm(p){
      const kind=p&&p.product_kind||'STANDARD',meta=productKindMeta(kind);
      const variantCount=p&&Array.isArray(p.variants)&&p.variants.length?p.variants.length:1;
      const hasChoices=variantCount>1;
      const typeCards=visibleProductKinds(kind).map(item=>'<button type="button" class="fcv3-product-kind-card'+(item.key===kind?' selected':'')+'" data-action="product-kind-select" data-kind="'+item.key+'" aria-pressed="'+(item.key===kind?'true':'false')+'"><span>'+item.icon+'</span><strong>'+item.label+'</strong><small>'+item.hint+'</small></button>').join('');
      const variants=variantRows(p,kind);
      return '<form class="fcv3-editor fcv3-product-wizard" data-form="product">'+(p&&p.id?'<input type="hidden" name="id" value="'+esc(p.id)+'">':'')+
        '<input type="hidden" name="product_kind" value="'+esc(kind)+'">'+
        '<section class="fcv3-wizard-section"><div class="fcv3-wizard-step-title"><span>1</span><div><h4>What type of item are you adding?</h4><p>Choose the closest Flame Chick menu item type. The details and prices can be edited below.</p></div></div>'+
        '<div class="fcv3-product-kind-grid">'+typeCards+'</div>'+
        '<div class="fcv3-kind-summary"><strong>'+meta.icon+' '+meta.label+'</strong><span>'+meta.hint+'</span></div></section>'+
        '<section class="fcv3-wizard-section"><div class="fcv3-wizard-step-title"><span>2</span><div><h4>Basic item details</h4><p>Give the product its menu name and choose where it belongs.</p></div></div>'+
        '<div class="fcv3-form-grid"><label>Menu category<select name="category_id" data-field="category_id" required><option value="">Select category</option>'+
        s.categories.filter(c=>c.category_kind==='menu'&&c.is_active!==false).map(c=>'<option value="'+esc(c.id)+'"'+(p&&p.category_id===c.id?' selected':'')+'>'+esc(c.name_en)+'</option>').join('')+
        '</select></label><label>Subcategory<select name="subcategory_id" data-field="subcategory_id"><option value="">No subcategory</option>'+s.subcategories.filter(x=>x.is_active!==false&&(!p||x.category_id===p.category_id)).map(x=>'<option value="'+esc(x.id)+'"'+(p&&p.subcategory_id===x.id?' selected':'')+'>'+esc(x.name_en)+'</option>').join('')+'</select></label>'+
        '<label>Product name<input name="name_en" maxlength="120" required value="'+esc(p&&p.name_en)+'" placeholder="e.g. OG Crunch Burger"></label>'+
        '<label>Urdu name<input name="name_ur" maxlength="120" value="'+esc(p&&p.name_ur)+'"></label>'+
        '<label>Sort order<input name="sort_order" type="number" min="0" step="1" value="'+esc(p?p.sort_order:0)+'"></label>'+
        '<label class="fcv3-wide">Description<textarea name="description_en" maxlength="2000" rows="2">'+esc(p&&p.description_en)+'</textarea></label>'+
        '<label class="fcv3-wide">Urdu description<textarea name="description_ur" maxlength="2000" rows="2">'+esc(p&&p.description_ur)+'</textarea></label></div>'+
        '<div class="fcv3-checks">'+checkbox('featured','Featured',!!(p&&p.featured))+checkbox('is_active','Active',p?p.is_active!==false:true)+checkbox('is_available','Available for ordering',p?p.is_available!==false:true)+'</div>'+(p?mediaEditor('products',p):'')+'</section>'+
        '<section class="fcv3-wizard-section"><div class="fcv3-wizard-step-title"><span>3</span><div><h4>Sizes, variants and prices</h4><p>'+((kind==='PIZZA')?'Create pizza sizes with individual prices. Add only the sizes this pizza actually offers.':(kind==='DRINK'?'Each drink volume has its own variant and selling price.':(kind==='SHAKE'?'Set the shake sizes and their individual prices.':'Use one simple price or add customer choices when needed.')))+'</p></div></div>'+
        '<div class="fcv3-guidance"><strong>'+ (hasChoices?'Customer chooses one of these options':'One complete menu item')+'</strong><p>'+(hasChoices?'Each option has its own price and availability.':'Customers see the product name and price. The internal default option stays behind the scenes until you add another choice.')+'</p></div>'+
        '<div class="fcv3-variants">'+variants+'</div>'+
        '<div class="fcv3-subhead"><div><h4>Need another choice?</h4><p>For example, Small / Medium / Large or Single / Double.</p></div><button type="button" class="fcv3-button" data-action="variant-add">+ Add customer choice</button></div>'+
        (kind==='DRINK'||kind==='SHAKE'?'<p class="fcv3-schedule-note">For drinks and shakes, complete the volume details under each variant. The price always belongs to the variant above.</p>':'')+'</section>'+
        productModifierSelector(p)+
        productScheduleSection(s.editor&&s.editor.productSchedule)+
        '<div class="fcv3-wizard-section"><div class="fcv3-wizard-step-title"><span>6</span><div><h4>Branch availability</h4><p>Save the item first. You can then set different availability for each active restaurant branch.</p></div></div>'+
        '<div class="fcv3-guidance"><strong>Global defaults apply to all branches</strong><p>After saving, use the Branches button on this product to override availability for individual branches. Branch overrides cannot reactivate a globally inactive product or variant.</p></div></div>'+
        '<div class="fcv3-editor-actions"><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel">Cancel</button><button type="submit" class="fcv3-button fcv3-primary">'+(p&&p.id?'Save product setup':'Save product to menu draft')+'</button></div></form>';
    }
    function subcategoryForm(subcategory){
      const editing=!!(subcategory&&subcategory.id);
      return '<form class="fcv3-editor" data-form="subcategory">'+(editing?'<input type="hidden" name="id" value="'+esc(subcategory.id)+'">':'')+
        '<div class="fcv3-form-grid"><label>Parent menu category<select name="category_id" required><option value="">Select parent category</option>'+
        s.categories.filter(c=>c.category_kind==='menu'&&c.is_active!==false).map(c=>'<option value="'+esc(c.id)+'"'+(subcategory&&subcategory.category_id===c.id?' selected':'')+'>'+esc(c.name_en)+'</option>').join('')+'</select></label>'+
        '<label>English name<input name="name_en" maxlength="120" required value="'+esc(subcategory&&subcategory.name_en)+'"></label>'+
        '<label>Urdu name<input name="name_ur" maxlength="120" value="'+esc(subcategory&&subcategory.name_ur)+'"></label>'+
        '<label>Sort order<input name="sort_order" type="number" min="0" step="1" value="'+esc(subcategory?subcategory.sort_order:0)+'"></label>'+
        (editing?'<label class="fcv3-check"><input type="checkbox" name="is_active"'+(subcategory.is_active?' checked':'')+'> Active</label>':'')+'</div>'+
        '<div class="fcv3-editor-actions"><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel">Cancel</button>'+
        '<button type="submit" class="fcv3-button fcv3-primary">'+(editing?'Save subcategory':'Create subcategory')+'</button></div></form>';
    }
    function categoryForm(category){
      const editing=!!(category&&category.id);
      return '<form class="fcv3-editor" data-form="category">'+(editing?'<input type="hidden" name="id" value="'+esc(category.id)+'">':'')+'<div class="fcv3-form-grid">'+
        (editing?'<input type="hidden" name="category_kind" value="'+esc(category.category_kind)+'"><label>Kind<input value="'+(category.category_kind==='deal'?'Deals':'Menu')+'" disabled></label>':
          '<input type="hidden" name="category_kind" value="menu"><label>Kind<input value="Menu" disabled></label>')+
        '<label>English name<input name="name_en" maxlength="120" required value="'+esc(category&&category.name_en)+'"></label><label>Urdu name<input name="name_ur" maxlength="120" value="'+esc(category&&category.name_ur)+'"></label>'+
        '<label>Sort order<input name="sort_order" type="number" min="0" step="1" value="'+esc(category?category.sort_order:0)+'"></label>'+
        (editing?'<label class="fcv3-check"><input type="checkbox" name="is_active"'+(category.is_active?' checked':'')+'> Active</label>':'')+'</div>'+(editing?mediaEditor('categories',category):'')+
        '<div class="fcv3-editor-actions"><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel">Cancel</button><button type="submit" class="fcv3-button fcv3-primary">'+(editing?'Save category changes':'Save category')+'</button></div></form>';
    }
    function burgerCategoryAnchor(){
      const matches=s.categories.filter(category=>category&&category.category_kind==='menu'&&category.is_active!==false&&category.name_en==='Chicken Burgers');
      if(matches.length!==1)return null;
      const category=matches[0];
      const products=s.products.filter(product=>product&&product.category_id===category.id&&product.is_active!==false&&String(product.name_en||'').trim().toLowerCase()==='burger');
      if(products.length!==1)return null;
      const product=products[0];
      const variants=(product.variants||[]).filter(variant=>variant&&variant.is_active!==false&&variant.is_standalone_sellable===false&&String(variant.size_label||'').trim().toLowerCase()==='included');
      if(variants.length!==1)return null;
      return {category,product,variant:variants[0]};
    }

    function modifierGroupForm(group,options){
      const editing=!!(group&&group.id),rows=Array.isArray(options)?options:[];
      const selection=group&&group.selection_mode||'ONE_OPTIONAL';
      const multiple=selection.startsWith('MULTIPLE_');
      return '<form class="fcv3-editor" data-form="modifierGroup">'+(editing?'<input type="hidden" name="group_id" value="'+esc(group.id)+'">':'')+
        '<div class="fcv3-warning">Reusable standalone menu modifiers. Name groups clearly, for example Extras, Toppings or Sauces. Assignments to products are saved separately. Fixed deal contents remain untouched.</div>'+
        '<div class="fcv3-form-grid"><label>Group name<input name="name_en" maxlength="120" required value="'+esc(group&&group.name_en)+'"></label>'+
        '<label>Urdu group name<input name="name_ur" maxlength="120" value="'+esc(group&&group.name_ur)+'"></label>'+
        '<label class="fcv3-check"><input type="checkbox" name="standalone_only"'+((!group||group.standalone_only!==false)?' checked':'')+'> Standalone products only</label>'+
        '<label>Selection rule<select name="selection_mode">'+MODIFIER_SELECTION_MODES.map(mode=>'<option value="'+mode+'"'+(selection===mode?' selected':'')+'>'+mode.replaceAll('_',' ')+'</option>').join('')+'</select></label>'+
        '<label>Minimum selections<input name="min_select" type="number" min="0" max="50" step="1" value="'+esc(group?group.min_select:0)+'" '+(multiple?'':'disabled')+'></label>'+
        '<label>Maximum selections<input name="max_select" type="number" min="1" max="50" step="1" value="'+esc(group?group.max_select:1)+'" '+(multiple?'':'disabled')+'></label>'+
        '<label>Display order<input name="sort_order" type="number" min="0" step="1" value="'+esc(group?group.sort_order:0)+'"></label>'+
        (editing?'<label class="fcv3-check"><input type="checkbox" name="group_active"'+(group.is_active?' checked':'')+'> Active (clear to archive)</label>':'')+'</div>'+
        '<div class="fcv3-subhead"><div><h4>Modifier options</h4><p>FREE has no extra price; FIXED has one extra price; BY_SIZE uses exact product variants.</p></div><button type="button" class="fcv3-button" data-action="modifier-option-add">+ Add option</button></div>'+
        '<div class="fcv3-modifier-options">'+modifierOptionRows(rows)+'</div>'+
        '<div class="fcv3-editor-actions"><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel">Cancel</button><button type="submit" class="fcv3-button fcv3-primary">Save modifier group</button></div></form>';
    }
    function modifierPriceEntries(group,product,assignment){
      const existing=new Map();
      (assignment&&Array.isArray(assignment.modifiers)?assignment.modifiers:[]).forEach(option=>(option.price_rules||[]).forEach(rule=>existing.set(option.id+':'+rule.product_variant_id,rule)));
      const entries=[];
      (group.modifiers||[]).filter(option=>option&&option.price_mode==='BY_SIZE').forEach(option=>{
        (product.variants||[]).forEach(variant=>{
          const prior=existing.get(option.id+':'+variant.id);
          if(!prior&&(variant.is_active===false||variant.is_standalone_sellable===false))return;
          entries.push({modifier_id:option.id,product_variant_id:variant.id,price:prior?String(prior.price):'',remove:false,variant,option,prior:prior||null});
        });
      });
      return entries;
    }
    function modifierAssignmentForm(group,product,assignment,entries){
      const active=assignment?assignment.is_active===true:true;
      const rows=(entries||[]).map((entry,index)=>{
        const blocked=entry.option.is_active===false||entry.variant.is_active===false||entry.variant.is_standalone_sellable===false;
        return '<tr data-modifier-price-row data-index="'+index+'"><td><strong>'+esc(entry.option.name_en)+'</strong></td>'+
          '<td>'+esc(entry.variant.size_label)+(entry.variant.is_standalone_sellable===false?' · Deal-only':'')+(entry.variant.is_active===false?' · Inactive':'')+'</td>'+
          '<td><input data-field="rule_price" type="number" min="0" step="0.01" value="'+esc(entry.price)+'" '+(blocked?'disabled':'')+' placeholder="PKR">'+(blocked&&entry.prior?'<small>Existing rule is read-only here; use Remove to clear it.</small>':'')+'</td>'+
          '<td>'+(entry.prior?'<label class="fcv3-check"><input data-field="rule_remove" type="checkbox"> Remove</label>':'—')+'</td></tr>';
      }).join('');
      const matrix=entries&&entries.length?'<div class="fcv3-table-wrap"><table><thead><tr><th>Modifier option</th><th>Exact variant</th><th>Extra price (PKR)</th><th>Remove</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p class="fcv3-empty">No BY_SIZE options in this group. FREE and FIXED prices are managed in the reusable group.</p>';
      return '<form class="fcv3-editor" data-form="modifierAssignment"><input type="hidden" name="product_id" value="'+esc(product.id)+'">'+
        '<input type="hidden" name="modifier_group_id" value="'+esc(group.id)+'">'+(assignment&&assignment.assignment_id?'<input type="hidden" name="assignment_id" value="'+esc(assignment.assignment_id)+'">':'')+
        '<div class="fcv3-warning"><strong>'+esc(group.name_en)+' → '+esc(product.name_en)+'</strong><small>Product assignment is separate from the reusable group. Every BY_SIZE rule refers to an exact product_variant_id.</small></div>'+
        '<label class="fcv3-check"><input type="checkbox" name="assignment_active"'+(active?' checked':'')+'> Assigned and active for this product</label>'+
        '<div class="fcv3-subhead"><div><h4>Per-variant option prices</h4><p>Blank new entries are left unset. Existing rules remain unless explicitly removed.</p></div></div>'+matrix+
        '<div class="fcv3-editor-actions"><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel">Cancel</button><button type="submit" class="fcv3-button fcv3-primary">Save product assignment</button></div></form>';
    }
    function readModifierOptionRows(form){
      return Array.from(form.querySelectorAll('[data-modifier-option-row]')).map(row=>({
        id:row.querySelector('[data-field="option_id"]')?.value||undefined,
        name_en:row.querySelector('[data-field="option_name_en"]').value,
        name_ur:row.querySelector('[data-field="option_name_ur"]').value,
        price_mode:row.querySelector('[data-field="option_price_mode"]').value,
        fixed_price:row.querySelector('[data-field="option_fixed_price"]').value,
        is_active:row.querySelector('[data-field="option_active"]').checked
      }));
    }
    function readModifierPriceEntries(form,entries){
      return (entries||[]).map((entry,index)=>{
        const row=form.querySelector('[data-modifier-price-row][data-index="'+index+'"]');
        return {...entry,price:row?row.querySelector('[data-field="rule_price"]').value:entry.price,
          remove:!!(row&&row.querySelector('[data-field="rule_remove"]')&&row.querySelector('[data-field="rule_remove"]').checked)};
      });
    }
    function modifierOptionRows(rows){
      const options=Array.isArray(rows)?rows:[];
      return options.map((option,index)=>{
        const id=option.id?'<input type="hidden" data-field="option_id" value="'+esc(option.id)+'">':'';
        return '<article class="fcv3-modifier-option-row" data-modifier-option-row>'+id+
          '<div class="fcv3-modifier-option-grid">'+
          '<label>Option name<input data-field="option_name_en" maxlength="120" required value="'+esc(option.name_en||'')+'"></label>'+
          '<label>Urdu name<input data-field="option_name_ur" maxlength="120" value="'+esc(option.name_ur||'')+'"></label>'+
          '<label>Price mode<select data-field="option_price_mode" '+(option.id&&option.price_mode==='BY_SIZE'?'disabled':'')+'>'+MODIFIER_PRICE_MODES.map(mode=>'<option value="'+mode+'"'+((option.price_mode||'FREE')===mode?' selected':'')+'>'+mode.replaceAll('_',' ')+'</option>').join('')+'</select></label>'+
          '<label>Fixed price (PKR)<input data-field="option_fixed_price" type="number" min="0" step="0.01" value="'+(option.fixed_price==null?'':esc(option.fixed_price))+'" '+(option.price_mode==='FIXED'?'':'disabled')+' placeholder="Only for FIXED"></label>'+
          '</div><div class="fcv3-checks"><label class="fcv3-check"><input type="checkbox" data-field="option_active"'+(option.is_active!==false?' checked':'')+'> Active</label>'+
          '<button type="button" class="fcv3-button fcv3-muted" data-action="modifier-option-remove">'+(option.id?'Archive option':'Remove new option')+'</button></div>'+
          (option.price_mode==='BY_SIZE'?'<small class="fcv3-choice-help">BY_SIZE is locked for this existing option while per-product rules may exist. Archive it and create a replacement to change its pricing model safely.</small>':'')+
          '</article>';
      }).join('');
    }
    async function loadModifierAssignments(productId){
      const product=s.products.find(item=>item&&item.id===productId);
      if(!product)throw Error('Select a loaded menu product before editing modifier assignments.');
      if(!product.is_active||!product.variants.some(v=>v&&v.is_active!==false&&v.is_standalone_sellable!==false))
        throw Error('Only active products with an active standalone-sellable variant can receive modifier assignments.');
      const expectedRevision=s.revision;
      const result=await request(READ.modifierAssignments,{product_id:productId},false);
      if(!isObj(result)||result.ok===false||!Array.isArray(result.items)||result.product_id!==productId||!Number.isSafeInteger(result.draft_revision))
        throw Error('Product modifier assignment response is invalid.');
      if(result.draft_revision!==expectedRevision){
        await refresh();
        throw Error('The catalog changed while loading product modifiers. Refresh completed; select the product again.');
      }
      s.modifierProduct=product;s.modifierAssignments=result.items;s.modifierContextRevision=expectedRevision;
      render();
      return result.items;
    }
    async function openModifierAssignment(groupId){
      const group=s.modifierGroups.find(item=>item&&item.id===groupId);
      if(!group||group.is_active!==true||group.standalone_only!==true)throw Error('Only an active standalone modifier group can be assigned.');
      if(!s.modifierProduct)throw Error('Choose a product first.');
      if(s.modifierContextRevision!==s.revision)throw Error('The modifier assignment list is out of date. Refresh and select the product again.');
      const assignment=s.modifierAssignments.find(item=>item.modifier_group&&item.modifier_group.id===group.id)||null;
      s.editor={type:'modifierAssignment',group,product:s.modifierProduct,assignment,priceEntries:modifierPriceEntries(group,s.modifierProduct,assignment)};
      s.editorRevision=s.revision;s.error=null;s.notice=null;render();
    }
    async function saveModifierGroup(form){
      const options=readModifierOptionRows(form);
      const payload=normalizeModifierGroupDraft({
        id:form.querySelector('[name="group_id"]')?.value||undefined,
        name_en:form.querySelector('[name="name_en"]').value,name_ur:form.querySelector('[name="name_ur"]').value,standalone_only:form.querySelector('[name="standalone_only"]').checked,
        selection_mode:form.querySelector('[name="selection_mode"]').value,min_select:Number(form.querySelector('[name="min_select"]').value),
        max_select:Number(form.querySelector('[name="max_select"]').value),sort_order:Number(form.querySelector('[name="sort_order"]').value||0),
        is_active:form.querySelector('[name="group_active"]')?form.querySelector('[name="group_active"]').checked:true,modifiers:options
      },s.editor&&s.editor.group?{...s.editor.group,modifiers:s.editor.modifiers}:null);
      if(Number.isSafeInteger(s.editorRevision)&&s.revision!==s.editorRevision)throw Error('The catalog changed while this modifier group was open. Close and reopen it before saving.');
      const saved=await write(WRITE.modifierGroup,payload);
      if(!saved.entity_id||!isObj(saved.record))throw Error('Modifier group save response is incomplete. Refresh and inspect the same group before retrying.');
      verifyModifierGroupReadback(saved.record,payload);
      const page=await readPage(READ.modifierGroups,{limit:50});
      if(page.draft_revision!==saved.draft_revision)throw Error('The catalog changed immediately after modifier group save. Refresh and inspect the same group.');
      const stored=page.items.find(item=>item&&item.id===saved.entity_id)||{...saved.record.group,modifiers:saved.record.modifiers};
      verifyModifierGroupReadback({group:stored,modifiers:stored.modifiers},payload);
      const merged=new Map();page.items.forEach(item=>merged.set(item.id,item));s.modifierGroups.forEach(item=>{if(!merged.has(item.id))merged.set(item.id,item);});merged.set(stored.id,stored);
      s.modifierGroups=Array.from(merged.values());s.pages.modifierGroups={hasMore:page.has_more===true,cursor:page.next_cursor||null};
      if(s.modifierProduct){
        const assignments=await request(READ.modifierAssignments,{product_id:s.modifierProduct.id},false);
        if(!isObj(assignments)||assignments.ok===false||assignments.product_id!==s.modifierProduct.id||!Array.isArray(assignments.items)||assignments.draft_revision!==page.draft_revision)
          throw Error('Modifier group was saved, but the selected product assignment list could not be refreshed at the same revision. Refresh before configuring prices.');
        s.modifierAssignments=assignments.items;s.modifierContextRevision=assignments.draft_revision;
      }else{s.modifierAssignments=[];s.modifierContextRevision=null;}
      s.revision=page.draft_revision;s.editor=null;s.editorRevision=null;s.notice='Modifier group saved and read back. The selected product assignments were refreshed; per-variant prices remain a separate save.';render();
    }
    async function saveModifierAssignment(form){
      const editor=s.editor;
      if(!editor||editor.type!=='modifierAssignment')throw Error('Open a modifier assignment before saving.');
      if(s.revision!==s.editorRevision||s.modifierContextRevision!==s.editorRevision)throw Error('The catalog changed while this product assignment was open. Refresh and reopen it before saving.');
      const entries=readModifierPriceEntries(form,editor.priceEntries);
      const payload=buildModifierAssignmentPayload({
        product:editor.product,group:editor.group,assignment:editor.assignment,
        is_active:form.querySelector('[name="assignment_active"]').checked,
        sort_order:editor.assignment?editor.assignment.sort_order:editor.group.sort_order,
        priceEntries:entries
      });
      const saved=await write(WRITE.modifierAssignment,payload);
      if(!isObj(saved.record))throw Error('Modifier assignment save response is incomplete. Refresh the same product before retrying.');
      verifyModifierAssignmentReadback(saved.record,payload);
      const result=await request(READ.modifierAssignments,{product_id:editor.product.id},false);
      if(!isObj(result)||result.ok===false||result.product_id!==editor.product.id||!Array.isArray(result.items)||result.draft_revision!==saved.draft_revision)
        throw Error('Modifier assignment read-back changed unexpectedly. Refresh the same product before retrying.');
      const stored=result.items.find(item=>item.modifier_group&&item.modifier_group.id===editor.group.id);
      if(!stored)throw Error('Saved modifier assignment is missing from the product read-back.');
      verifyModifierAssignmentReadback({assignment:{id:stored.assignment_id,modifier_group_id:stored.modifier_group.id,product_id:editor.product.id,is_active:stored.is_active,sort_order:stored.sort_order},price_rules:(stored.modifiers||[]).flatMap(option=>(option.price_rules||[]).map(rule=>({...rule,modifier_id:option.id})))},payload);
      s.modifierAssignments=result.items;s.modifierContextRevision=result.draft_revision;s.revision=result.draft_revision;
      s.editor=null;s.editorRevision=null;s.notice='Product modifier assignment and exact-variant prices saved and read back.';render();
    }
    function componentChoiceForm(option,group,optionIndex){
      const burger=/burger/i.test(String(group.display_name||''));
      const burgerCategory=burger?s.categories.find(category=>category&&category.is_active===true&&
        category.category_kind==='menu'&&String(category.name_en||'').trim().toLowerCase()==='chicken burgers'):null;
      const product=s.products.find(p=>p&&p.id===option.product_id)||null;
      const products=burger
        ?eligibleChoiceProducts(s.products,{standaloneOnly:true,categoryId:burgerCategory?burgerCategory.id:'__missing_chicken_burgers_category__'})
        :eligibleChoiceProducts(s.products);
      // Preserve a currently linked fixed Burger component (including a deal-only
      // generic Burger) so merely opening and saving it cannot silently rewrite it.
      if(product&&!products.some(item=>item.id===product.id))products.unshift(product);
      const variants=product?product.variants.filter(v=>v&&v.is_active===true&&
        (!burger||v.is_standalone_sellable===true||v.id===option.product_variant_id)):[];
      const variant=variants.find(v=>v.id===option.product_variant_id)||variants[0]||null;
      const choiceHelp=burger
        ?(group.options.length>1?'Customers choose from these approved Chicken Burgers for each required Burger slot. Every choice is included in the fixed deal price.':
          'This Burger is fixed while only one option is configured. Add choices to let customers choose from the Chicken Burgers menu.')
        :'Fixed included item. Customers are not offered substitutions.';
      return '<article class="fcv3-choice-row" data-choice-row data-choice-index="'+optionIndex+'">'+
        '<input type="hidden" data-field="option_id" value="'+esc(option.option_id||'')+'">'+
        '<label>'+(burger?'Burger choice':'Included product')+'<select data-field="product_id" data-choice-product required><option value="">Choose an exact product…</option>'+
        products.map(p=>'<option value="'+esc(p.id)+'"'+(product&&p.id===product.id?' selected':'')+'>'+esc(p.name_en)+'</option>').join('')+'</select></label>'+
        '<label>Variant<select data-field="product_variant_id" data-choice-variant required>'+
        (variants.length?'<option value="">Choose exact variant…</option>'+variants.map(v=>'<option value="'+esc(v.id)+'"'+(variant&&v.id===variant.id?' selected':'')+'>'+esc(v.size_label)+(v.is_standalone_sellable===false?' · Deal-only':'')+'</option>').join(''):'<option value="">Choose a product first</option>')+
        '</select></label><small class="fcv3-choice-help">'+esc(choiceHelp)+
        (!burgerCategory&&burger&&group.options.length>1?' Activate the Chicken Burgers category before configuring customer choices.':'')+'</small>'+
        (burger&&group.options.length>1?'<button type="button" class="fcv3-button fcv3-danger" data-action="component-choice-remove">Remove burger choice</button>':'')+
        '</article>';
    }
    function componentForm(c,index){
      const group={...c,options:Array.isArray(c.options)?c.options:[]},burger=/burger/i.test(String(c.display_name||''));
      if(group.options.length>1&&!burger)throw Error('Only Burger groups may contain customer-selectable choices.');
      const quantity=Number(group.quantity)||1,repeat=typeof group.allow_repeat_option==='boolean'?group.allow_repeat_option:quantity>1;
      const maxPer=group.max_units_per_option==null?(burger&&repeat?quantity:''):group.max_units_per_option;
      const choiceRows=(group.options.length?group.options:[{}]).map((option,optionIndex)=>componentChoiceForm(option,group,optionIndex)).join('');
      return '<article class="fcv3-component-row" data-component-group data-group-index="'+index+'">'+
        (group.group_id?'<input type="hidden" data-field="group_id" value="'+esc(group.group_id)+'">':'')+
        '<div class="fcv3-component-grid"><label>Included item label<input data-field="display_name" maxlength="120" required value="'+esc(group.display_name)+'"></label>'+
        '<label>Fixed quantity<input data-field="quantity" type="number" min="1" max="100" step="1" required value="'+esc(quantity)+'"></label></div>'+
        '<label class="fcv3-check" data-repeat-option'+(burger?'':' hidden')+'><input type="checkbox" data-field="allow_repeat_option"'+(repeat?' checked':'')+'> Allow the same burger more than once</label>'+
        '<input type="number" data-field="max_units_per_option" min="1" max="'+esc(quantity)+'" value="'+esc(maxPer||'')+'"'+(repeat?'':' disabled')+' hidden>'+
        '<div class="fcv3-choice-list">'+choiceRows+'</div>'+
        (burger?'<div class="fcv3-choice-actions"><button type="button" class="fcv3-button" data-action="component-choice-add">+ Add burger choice</button><small>Customers can choose each required burger from the configured list. Choices are included at no extra charge.</small></div>':'')+
        '<button type="button" class="fcv3-button fcv3-danger" data-action="component-remove">Remove component group</button></article>';
    }
    function validateFixedDealComponentChoices(groups){
      if(!Array.isArray(groups)||groups.length<1||groups.length>40)throw Error('A fixed deal needs between 1 and 40 component groups.');
      groups.forEach(group=>{
        const burger=/burger/i.test(String(group.display_name||''));
        if(!Number.isSafeInteger(group.quantity)||group.quantity<1||group.quantity>100)throw Error((group.display_name||'A component group')+' needs a valid fixed quantity.');
        if(!Array.isArray(group.options)||group.options.length<1||group.options.length>40)
          throw Error((group.display_name||'A component group')+' needs between 1 and 40 product choices.');
        if(!burger&&group.options.length!==1)throw Error((group.display_name||'A component group')+' must contain exactly one fixed product variant.');
        let burgerCategory=null;
        if(burger&&group.options.length>1){
          burgerCategory=s.categories.find(item=>item&&item.is_active===true&&item.category_kind==='menu'&&
            String(item.name_en||'').trim().toLowerCase()==='chicken burgers');
          if(!burgerCategory)throw Error('Activate the Chicken Burgers category before configuring customer-selectable Burger choices.');
        }
        const seen=new Set();
        group.options.forEach(option=>{
          const product=option&&s.products.find(p=>p&&p.id===option.product_id);
          const variant=product&&product.variants.find(v=>v&&v.id===option.product_variant_id);
          if(!product||product.is_active!==true||!variant||variant.is_active!==true||!isVariantLinkedToProduct(product,variant))
            throw Error((group.display_name||'A component group')+' must use an active product and one of that product’s active variants.');
          if(seen.has(variant.id))throw Error((group.display_name||'A component group')+' cannot contain the same product variant more than once.');
          seen.add(variant.id);
          if(burgerCategory&&(product.category_id!==burgerCategory.id||variant.is_standalone_sellable!==true))
            throw Error('Customer-selectable Burger choices must be active standalone variants in the Chicken Burgers category. Deal-only products remain fixed included items.');
        });
      });
      return true;
    }
    function readComponentGroups(form,options={}){
      const validate=options.validate!==false;
      const groups=Array.from(form.querySelectorAll('[data-component-group]')).map(group=>{
        const choices=Array.from(group.querySelectorAll('[data-choice-row]'));
        const quantity=Number(group.querySelector('[data-field="quantity"]').value);
        const displayName=group.querySelector('[data-field="display_name"]').value;
        const burger=/burger/i.test(displayName);
        const repeatControl=group.querySelector('[data-field="allow_repeat_option"]');
        const repeat=burger?!!(repeatControl&&repeatControl.checked):quantity>1;
        const maxControl=group.querySelector('[data-field="max_units_per_option"]');
        const maxPer=repeat&&maxControl&&maxControl.value!==''?Number(maxControl.value):(repeat&&!burger&&maxControl?null:repeat?quantity:null);
        if(validate&&(!choices.length||(!burger&&choices.length!==1)))
          throw Error(burger?'Add at least one Burger choice.':'Every non-Burger component must contain exactly one fixed product variant.');
        return {group_id:group.querySelector('[data-field="group_id"]')?.value||null,display_name:displayName,
          quantity,allow_repeat_option:repeat,max_units_per_option:maxPer,
          options:choices.map(row=>({option_id:row.querySelector('[data-field="option_id"]')?.value||null,
            product_id:row.querySelector('[data-field="product_id"]').value,
            product_variant_id:row.querySelector('[data-field="product_variant_id"]').value}))};
      });
      if(validate)validateFixedDealComponentChoices(groups);
      return groups;
    }
    function scheduleWeeklyRow(row={}){
      const days=Array.isArray(row.days)?row.days:[];
      const idMap=JSON.stringify(row.window_ids||{});
      return '<article class="fcv3-schedule-row" data-schedule-window><input type="hidden" data-field="schedule_window_ids" value="'+esc(idMap)+'">'+
        '<div class="fcv3-schedule-row-head"><strong>Repeating weekly</strong><button type="button" class="fcv3-button fcv3-danger" data-action="schedule-window-remove">Remove period</button></div>'+
        '<div class="fcv3-day-picker" aria-label="Days this period applies to">'+WEEKDAY_LABELS.map((day,index)=>'<label><input type="checkbox" data-schedule-day value="'+(index+1)+'"'+(days.includes(index+1)?' checked':'')+'><span>'+day.slice(0,3)+'</span></label>').join('')+'</div>'+
        '<div class="fcv3-schedule-time-grid"><label>From<input type="time" data-field="local_start" value="'+esc(row.local_start)+'" '+(row.is_all_day?'disabled':'')+'></label>'+
        '<label>Until<input type="time" data-field="local_end" value="'+esc(row.local_end)+'" '+(row.is_all_day?'disabled':'')+'></label>'+
        '<label class="fcv3-schedule-all-day"><input type="checkbox" data-field="is_all_day"'+(row.is_all_day?' checked':'')+'> Available all day</label></div>'+
        '<div class="fcv3-schedule-date-grid"><label>Start date (optional)<input type="date" data-field="effective_from" value="'+esc(row.effective_from)+'"></label>'+
        '<label>End date (optional)<input type="date" data-field="effective_to" value="'+esc(row.effective_to)+'"></label></div>'+
        '<small>Leave both dates blank to repeat every week. Add another period for a second time on the same day.</small></article>';
    }
    function scheduleOneOffRow(row={}){
      return '<article class="fcv3-schedule-row" data-schedule-oneoff><input type="hidden" data-field="schedule_window_id" value="'+esc(row.id)+'">'+
        '<div class="fcv3-schedule-row-head"><strong>One-time availability</strong><button type="button" class="fcv3-button fcv3-danger" data-action="schedule-oneoff-remove">Remove period</button></div>'+
        '<div class="fcv3-schedule-time-grid"><label>Starts (Pakistan time)<input type="datetime-local" data-field="starts_at" value="'+esc(row.starts_at)+'"></label>'+
        '<label>Ends (Pakistan time)<input type="datetime-local" data-field="ends_at" value="'+esc(row.ends_at)+'"></label></div>'+
        '<small>Use this for a single special date instead of a repeating weekly schedule.</small></article>';
    }
    function dealForm(){
      const editing=!!(s.dealDraft&&s.dealDraft.id),dealId=editing?s.dealDraft.id:'';
      const schedule=s.dealDraft&&s.dealDraft.schedule?s.dealDraft.schedule:{enabled:false,weekly_windows:[],one_off_windows:[]};
      const weekly=Array.isArray(schedule.weekly_windows)?schedule.weekly_windows:[];
      const oneOff=Array.isArray(schedule.one_off_windows)?schedule.one_off_windows:[];
      const dealType=s.dealDraft&&s.dealDraft.deal_type||(schedule.enabled?'TIME_LIMITED_BUNDLE':'FIXED_BUNDLE');
      return '<form class="fcv3-editor" data-form="deal" data-deal-id="'+esc(dealId)+'">'+
        (editing?'<input type="hidden" name="deal_id" value="'+esc(dealId)+'"><div class="fcv3-warning"><strong>Editing: '+esc(s.dealDraft.title)+'</strong><small>Confirm this exact deal before saving. Deal ID: '+esc(dealId)+'</small></div>':'')+
        '<section class="fcv3-wizard-section fcv3-deal-type-section"><div class="fcv3-wizard-step-title"><span>1</span><div><h4>What type of deal are you adding?</h4><p>Choose a deal format before configuring the included items. Time limits can be changed later.</p></div></div>'+
        '<div class="fcv3-product-kind-grid fcv3-deal-kind-grid">'+
        '<button type="button" class="fcv3-product-kind-card'+(dealType==='FIXED_BUNDLE'?' selected':'')+'" data-action="deal-kind-select" data-kind="FIXED_BUNDLE" aria-pressed="'+(dealType==='FIXED_BUNDLE'?'true':'false')+'"><span>🍱</span><strong>Fixed bundle</strong><small>Exact products and quantities for one set deal price. Available all day unless you add a schedule.</small></button>'+
        '<button type="button" class="fcv3-product-kind-card'+(dealType==='TIME_LIMITED_BUNDLE'?' selected':'')+'" data-action="deal-kind-select" data-kind="TIME_LIMITED_BUNDLE" aria-pressed="'+(dealType==='TIME_LIMITED_BUNDLE'?'true':'false')+'"><span>⏰</span><strong>Time-limited bundle</strong><small>The same fixed bundle, offered only on selected days, hours or dates.</small></button>'+
        '<button type="button" class="fcv3-product-kind-card" disabled aria-disabled="true"><span>🧩</span><strong>Variable-priced deal</strong><small>Paid upgrades and prices that change with selections remain disabled. Burger choices inside a fixed-price bundle are supported.</small></button>'+
        '<button type="button" class="fcv3-product-kind-card" disabled aria-disabled="true"><span>🏷️</span><strong>Discount / promotion</strong><small>Not enabled yet. No discount engine is being applied by this editor.</small></button></div>'+
        '<div class="fcv3-kind-summary"><strong>'+(dealType==='TIME_LIMITED_BUNDLE'?'⏰ Time-limited fixed bundle':'🍱 Fixed bundle')+'</strong><span>The deal price and required quantities stay fixed. Burger groups with multiple approved options let customers choose their burgers at no extra charge.</span></div></section>'+
        '<div class="fcv3-guidance"><strong>How the fixed bundle works</strong><p>You set the deal price and required quantities. Other items stay fixed; a Burger group can offer approved choices for each required burger, all included in the set price.</p></div>'+
        '<div class="fcv3-form-grid"><label>Deal title<input name="title" maxlength="160" required value="'+esc(s.dealDraft&&s.dealDraft.title)+'"></label>'+
        '<label>Deal price (PKR)<input name="base_price" type="number" min="0" step="0.01" required value="'+esc(s.dealDraft&&s.dealDraft.base_price)+'"></label>'+
        '<label class="fcv3-wide">Description<textarea name="description_en" maxlength="3000" rows="2">'+esc(s.dealDraft&&s.dealDraft.description_en)+'</textarea></label>'+
        '<label>Display order<input name="sort_order" type="number" min="0" step="1" value="'+esc(s.dealDraft?s.dealDraft.sort_order??0:s.deals.length+1)+'"></label>'+
        (editing?'<label class="fcv3-check"><input type="checkbox" name="deal_active"'+(s.dealDraft.is_active?' checked':'')+'> Active (clear to archive)</label><label class="fcv3-check"><input type="checkbox" name="deal_available"'+(s.dealDraft.is_available?' checked':'')+'> Available to order</label>':'')+'</div>'+
        '<section class="fcv3-schedule-builder"><div class="fcv3-schedule-heading"><div><h4>When can customers order this deal?</h4><p>Set your own days and hours. All times use Pakistan time (Asia/Karachi).</p></div></div>'+
        '<label class="fcv3-schedule-enable"><input type="checkbox" name="schedule_enabled"'+(schedule.enabled?' checked':'')+'> Limit this deal to selected times</label>'+
        '<div class="fcv3-schedule-content" data-schedule-content'+(schedule.enabled?'':' hidden')+'>'+
        '<div class="fcv3-guidance"><strong>Weekly schedule</strong><p>Select the days and times this deal repeats. Add more than one period when you want separate service windows.</p></div>'+
        '<div class="fcv3-schedule-windows" data-schedule-windows>'+weekly.map(scheduleWeeklyRow).join('')+'</div>'+
        '<div class="fcv3-schedule-actions"><button type="button" class="fcv3-button" data-action="schedule-window-add">+ Add weekly period</button><button type="button" class="fcv3-button" data-action="schedule-oneoff-add">+ Add one-time period</button></div>'+
        '<div class="fcv3-schedule-oneoffs" data-schedule-oneoffs>'+oneOff.map(scheduleOneOffRow).join('')+'</div>'+
        (schedule.id?'<p class="fcv3-schedule-note">This deal currently uses "'+esc(schedule.name)+'". Changes are saved to a separate schedule for this deal, so another deal using the current hours is not changed.</p>':'<p class="fcv3-schedule-note">Leave scheduling off to make the deal available all day, subject to its active and availability settings.</p>')+
        '</div></section>'+
        (editing?mediaEditor('deals',s.dealRecord):'')+
        '<div class="fcv3-subhead"><div><h4>Included items</h4><p>Set each item and quantity. Add multiple options to a Burger group when customers may choose their burger; all remain included in the fixed deal price.</p></div><button type="button" class="fcv3-button" data-action="component-add">+ Add included item</button></div>'+
        '<div class="fcv3-components">'+s.components.map(componentForm).join('')+'</div>'+
        '<div class="fcv3-editor-actions"><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel">Cancel</button><button type="submit" class="fcv3-button fcv3-primary">'+(editing?'Save '+esc(s.dealDraft.title)+' changes':'Create fixed deal')+'</button></div></form>';
    }
    function branchSelect(field,value,canBeAvailable,disabled){
      const current=value===true?'true':value===false?'false':'';
      const options='<option value=""'+(current===''?' selected':'')+'>Use global default</option>'+
        (canBeAvailable?'<option value="true"'+(current==='true'?' selected':'')+'>Available</option>':
          current==='true'?'<option value="true" selected disabled>Available (blocked by global setting)</option>':'')+
        '<option value="false"'+(current==='false'?' selected':'')+'>Unavailable</option>';
      return '<select data-field="'+field+'" '+(disabled?'disabled':'')+'>'+options+'</select>';
    }
    function productBranchAvailabilityForm(){
      const data=s.branchData,branches=data&&Array.isArray(data.branches)?data.branches:[];
      const product=data&&data.product||{};
      const rows=branches.map(branch=>{
        const inactive=branch.is_active!==true;
        const hasOverride=branch.product_override!==null||(branch.variants||[]).some(v=>v.override!==null);
        const controlsDisabled=true;
        const variantRows=(branch.variants||[]).map(variant=>{
          const canEnable=product.is_active===true&&product.is_available===true&&variant.is_active===true&&variant.is_available===true;
          return '<tr data-branch-variant="'+esc(variant.id)+'"><td>'+esc(variant.size_label)+'</td><td>'+esc(cash(variant.price))+'</td>'+
            '<td>'+branchSelect('variant_available',inactive?null:variant.override,canEnable,controlsDisabled)+'<small>'+(variant.effective_available?'Available at this branch':'Not currently sellable')+'</small></td></tr>';
        }).join('');
        const includeControl=inactive
          ?(hasOverride?'<label class="fcv3-check"><input type="checkbox" data-branch-include> Reset inactive branch overrides</label>':'<small>No overrides to reset for this inactive branch.</small>')
          :'<label class="fcv3-check"><input type="checkbox" data-branch-include> Include this branch in the save</label>';
        return '<article class="fcv3-category-card" data-branch-row data-branch-id="'+esc(branch.id)+'" data-branch-active="'+(branch.is_active?'true':'false')+'" data-branch-reset="'+(inactive&&hasOverride?'true':'false')+'">'+
          '<div><strong>'+esc(branch.name)+'</strong><small>'+esc(branch.branch_code)+' · '+(branch.is_active?'Active branch':'Inactive branch')+'</small></div>'+
          includeControl+
          '<label>Whole product '+branchSelect('product_available',inactive?null:branch.product_override,product.is_active===true&&product.is_available===true,controlsDisabled)+'</label>'+
          (variantRows?'<div class="fcv3-table-wrap"><table><thead><tr><th>Variant</th><th>Global price</th><th>Branch availability</th></tr></thead><tbody>'+variantRows+'</tbody></table></div>':'<small>No variants are currently linked to this product.</small>')+
          (inactive&&hasOverride?'<small>Inactive branch overrides are cleared automatically when you save.</small>':'')+
          '</article>';
      }).join('');
      return '<form class="fcv3-editor" data-form="branchAvailability"><div class="fcv3-warning"><strong>'+esc(product.name_en||'Selected product')+'</strong><p>For each active branch, select “Include this branch in the save” first to unlock its controls. Only selected branches are changed. Inactive branch overrides are cleared only when you explicitly select their reset option. “Use global default” removes a sparse override; it does not change the global product, variant or price.</p></div>'+
        '<div class="fcv3-category-grid">'+(rows||'<p class="fcv3-empty">No branches were returned for this restaurant.</p>')+'</div>'+
        '<div class="fcv3-editor-actions"><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel">Cancel</button><button type="submit" class="fcv3-button fcv3-primary" '+(branches.length?'':'disabled')+'>Save branch availability</button></div></form>';
    }
    function readBranchAvailabilityRows(form){
      return Array.from(form.querySelectorAll('[data-branch-row]')).map(row=>({
        id:row.dataset.branchId,name:row.querySelector('strong')?.textContent||'Branch',
        is_active:row.dataset.branchActive==='true',
        include:!!row.querySelector('[data-branch-include]')?.checked,
        product_available:row.querySelector('[data-field="product_available"]')?.value===''?null:row.querySelector('[data-field="product_available"]')?.value==='true',
        variants:Array.from(row.querySelectorAll('[data-branch-variant]')).map(variantRow=>({
          product_variant_id:variantRow.dataset.branchVariant,
          is_available:variantRow.querySelector('[data-field="variant_available"]')?.value===''?null:variantRow.querySelector('[data-field="variant_available"]')?.value==='true'
        }))
      }));
    }
    async function openProductBranchAvailability(productId){
      const product=s.products.find(item=>item&&item.id===productId);
      if(!product)throw Error('Refresh products and select a loaded product before setting branch availability.');
      if(s.editor)throw Error('Save or close the current editor before opening branch availability.');
      s.branchLoadingProductId=productId;s.error=null;s.notice=null;
      try{
        render();
        const expectedRevision=s.revision;
        const result=await request(READ.productBranchAvailability,{product_id:productId},false);
        if(!isObj(result)||result.ok===false||result.product?.id!==productId||!Array.isArray(result.branches)||!Number.isSafeInteger(result.draft_revision))
          throw Error('Branch availability response is invalid.');
        if(result.draft_revision!==expectedRevision){
          await refresh();
          throw Error('The catalog changed while branch availability was loading. Reopen the product.');
        }
        if(s.products.find(item=>item.id===productId)!==product)throw Error('The product list changed while branch availability was loading. Reopen it.');
        s.branchData=result;
        s.editor={type:'branchAvailability',product};
        s.editorRevision=expectedRevision;s.error=null;s.notice=null;
      }catch(error){
        s.error=error&&error.message||'Branch availability could not be loaded.';
        throw error;
      }finally{
        s.branchLoadingProductId=null;
        render();
      }
    }
    async function saveBranchAvailability(form){
      const raw=readBranchAvailabilityRows(form).filter(branch=>branch.include);
      if(!raw.length)throw Error('Select at least one active branch to update, or reset an inactive branch with existing overrides.');
      const variantRows=(s.branchData.branches[0]&&s.branchData.branches[0].variants)||[];
      const product={...s.branchData.product,variants:variantRows.map(variant=>({
        id:variant.id,size_label:variant.size_label,is_active:variant.is_active,is_available:variant.is_available
      }))};
      const payload=normalizeBranchAvailabilityDraft(s.branchData.product.id,product,raw);
      if(new TextEncoder().encode(JSON.stringify(payload)).byteLength>60000)
        throw Error('This branch update is too large for one safe command. Select fewer branches and save them in separate batches.');
      const saved=await write(WRITE.productBranchAvailability,payload);
      const back=await read(READ.productBranchAvailability,{product_id:payload.product_id});
      if(back.draft_revision!==saved.draft_revision)throw Error('Branch availability was saved, but the catalog changed before the read-back completed. Refresh before editing again.');
      verifyBranchAvailabilityReadback(back,payload);
      s.branchData=back;s.revision=back.draft_revision;s.editor=null;s.editorRevision=null;
      s.notice='Product and variant branch overrides were saved and read back. Global product status and prices were not changed.';
      render();
    }
    function render(){
      if(!el)return;
      const title=s.page==='products'?'Menu & Products':s.page==='categories'?'Categories & Subcategories':s.page==='modifiers'?'Extras, Toppings & Sauces':'Deals & Offers';
      const menuCategories=s.categories.filter(c=>c.category_kind==='menu');
      const query=String(s.search||'').trim().toLowerCase();
      const productRows=s.products.filter(p=>!query||[p.name_en,p.name_ur,p.description_en].some(x=>String(x||'').toLowerCase().includes(query))).map(p=>{
        const standalone=p.variants.filter(v=>v.is_standalone_sellable!==false),dealOnly=p.variants.filter(v=>v.is_standalone_sellable===false);
        const image=mediaClient&&p.image_current_path?mediaClient.publicUrl(p.image_current_path):null;
        return '<tr><td><div class="fcv3-product-cell">'+(image?'<img src="'+esc(image)+'" alt="" loading="lazy">':'<span class="fcv3-thumb">✦</span>')+'<div><strong>'+esc(p.name_en)+'</strong><small>'+esc(p.name_ur||'')+'</small><small>'+esc(p.description_en||'')+'</small></div></div></td>'+
          '<td>'+esc(categoryLabel(p.category_id))+(p.subcategory_id?'<small>'+esc(s.subcategories.find(x=>x.id===p.subcategory_id)?.name_en||'')+'</small>':'')+'</td>'+
          '<td>'+(standalone.length?esc(standalone.length===1?cash(standalone[0].price):standalone.map(v=>v.size_label+' · '+cash(v.price)).join(' / ')):'—')+(dealOnly.length?'<small>'+dealOnly.length+' deal-only variant(s)</small>':'')+'</td>'+
          '<td>'+(p.is_active?(p.is_available?'Active':'Unavailable'):'Archived')+'</td><td><div class="fcv3-card-actions"><button class="fcv3-button" data-action="product-edit" data-id="'+esc(p.id)+'">Edit</button><button class="fcv3-button" data-action="product-branches" data-id="'+esc(p.id)+'"'+(s.branchLoadingProductId===p.id?' disabled':'')+'>Branches</button></div></td></tr>';
      }).join('');
      const categoryRows=menuCategories.map(c=>{
        const image=mediaClient&&c.image_current_path?mediaClient.publicUrl(c.image_current_path):null,subs=s.subcategories.filter(x=>x.category_id===c.id);
        return '<article class="fcv3-category-card">'+(image?'<img src="'+esc(image)+'" alt="" loading="lazy">':'<span class="fcv3-thumb">▦</span>')+'<div><strong>'+esc(c.name_en)+'</strong><small>'+esc(c.name_ur||'')+'</small><small>'+subs.length+' subcategories · '+(c.is_active?'Active':'Hidden')+'</small></div><button class="fcv3-button" data-action="category-edit" data-id="'+esc(c.id)+'">Edit</button></article>';
      }).join('');
      const subcategoryRows=s.subcategories.map(x=>'<tr><td><strong>'+esc(x.name_en)+'</strong><small>'+esc(x.name_ur||'')+'</small></td><td>'+esc(categoryLabel(x.category_id))+'</td><td>'+(x.is_active?'Active':'Hidden')+'</td><td><button class="fcv3-button" data-action="subcategory-edit" data-id="'+esc(x.id)+'">Edit</button></td></tr>').join('');
      const collectionHtml=s.collections.map(c=>{
        const deals=s.deals.filter(d=>d.collection_id===c.id),page=s.pages.deals[c.id];
        return '<section class="fcv3-collection"><h4>'+esc(c.name_en)+'</h4><div class="fcv3-deals">'+(deals.length?deals.map(d=>'<article class="fcv3-deal-card"><div><strong>'+esc(d.title)+'</strong><small>'+(d.active_variant_count||0)+' active variant(s) · '+(d.is_active?'Active':'Draft / hidden')+'</small></div><div class="fcv3-card-actions"><button class="fcv3-button" data-action="deal-detail" data-id="'+esc(d.id)+'">Inspect</button><button class="fcv3-button" data-action="deal-edit" data-id="'+esc(d.id)+'" data-title="'+esc(d.title)+'"'+(s.editorLoadingDealId?' disabled':'')+'>Edit</button></div></article>').join(''):'<p class="fcv3-empty">No deals in this collection.</p>')+(page&&page.hasMore&&page.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="deals" data-collection-id="'+esc(c.id)+'">Load 50 more deals</button>':'')+'</div></section>';
      }).join('');
      const editorTitle=s.editor&&s.editor.type==='branchAvailability'?'Branch availability · '+esc(s.editor.product.name_en):s.editor&&s.editor.type==='product'?(s.editor.product&&s.editor.product.id?'Edit '+productKindMeta(s.editor.product.product_kind).label.toLowerCase()+' · '+esc(s.editor.product.name_en||'product'):'Add menu item'):s.editor&&s.editor.type==='category'?(s.editor.category?'Edit category':'Add category'):s.editor&&s.editor.type==='subcategory'?(s.editor.subcategory?'Edit subcategory':'Add subcategory'):s.editor&&s.editor.type==='modifierGroup'?(s.editor.group?'Edit modifier group':'Add modifier group'):s.editor&&s.editor.type==='modifierAssignment'?'Assign '+esc(s.editor.group.name_en)+' to '+esc(s.editor.product.name_en):(s.dealDraft&&s.dealDraft.id?'Edit fixed deal · '+esc(s.dealDraft.title):'Create fixed deal');
      const sectionTabs=[['products','Products'],['categories','Categories'],['deals','Deals'],['modifiers','Extras']];
      const sectionNav='<nav class="fcv3-section-tabs" aria-label="Menu sections">'+sectionTabs.map(([key,label])=>'<button type="button" class="fcv3-button '+(s.page===key?'fcv3-primary':'')+'" data-action="section-switch" data-section="'+key+'" aria-current="'+(s.page===key?'page':'false')+'">'+label+'</button>').join('')+'</nav>';
      let pageBody='';
      if(s.page==='modifiers'){
        const eligibleProducts=s.products.filter(product=>product&&product.is_active!==false&&(product.variants||[]).some(v=>v&&v.is_active!==false&&v.is_standalone_sellable!==false));
        const groupRows=s.modifierGroups.map(group=>{
          const assignment=s.modifierAssignments.find(x=>x.modifier_group&&x.modifier_group.id===group.id);
          const status=s.modifierProduct?(assignment?(assignment.is_active?'Assigned to selected product':'Archived on selected product'):'Not assigned to selected product'):'Select a product to see its assignments';
          return '<article class="fcv3-modifier-card"><div><strong>'+esc(group.name_en)+'</strong><small>'+esc(group.name_ur||'')+'</small><small>'+esc(group.selection_mode.replaceAll('_',' ').toLowerCase())+' · '+group.min_select+'–'+group.max_select+' selections · '+(group.modifiers||[]).length+' options · '+(group.is_active?'Active':'Archived')+'</small><small>'+esc(status)+'</small></div><div class="fcv3-card-actions"><button class="fcv3-button" data-action="modifier-group-edit" data-id="'+esc(group.id)+'">Edit group</button><button class="fcv3-button" data-action="modifier-group-product" data-id="'+esc(group.id)+'" '+(!group.is_active||!group.standalone_only||!s.modifierProduct?'disabled':'')+'>'+(assignment?'Configure product':'Assign to product')+'</button></div></article>';
        }).join('');
        const productPicker='<div class="fcv3-toolbar"><div><h3>Choose a menu product</h3><p>Groups can be reused on multiple active products. Assignments and BY_SIZE prices are saved one product at a time.</p></div>'+
          '<label>Product<select data-modifier-product-select><option value="">Select an active product…</option>'+eligibleProducts.map(product=>'<option value="'+esc(product.id)+'"'+(s.modifierProduct&&s.modifierProduct.id===product.id?' selected':'')+'>'+esc(product.name_en)+'</option>').join('')+'</select></label></div>';
        pageBody='<div class="fcv3-toolbar"><div><h3>Extras, toppings and sauces</h3><p>Create reusable groups with bilingual options and selection rules. FREE, FIXED or exact-variant BY_SIZE pricing is configured separately.</p></div><button class="fcv3-button fcv3-primary" data-action="modifier-group-add">+ Add modifier group</button></div>'+
          productPicker+
          (s.pages.products.hasMore&&s.pages.products.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="products">Load 50 more products</button>':'')+
          '<div class="fcv3-modifier-list">'+(groupRows||'<p class="fcv3-empty">No modifier groups are in this draft yet.</p>')+'</div>'+
          (s.pages.modifierGroups.hasMore&&s.pages.modifierGroups.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="modifierGroups">Load 50 more modifier groups</button>':'');
      }else if(s.page==='products'){
        pageBody='<div class="fcv3-toolbar"><div><h3>Products and variants</h3><p>Manage names, descriptions, categories, photos, availability and typed prices. Deal-only variants remain separate from standalone menu items.</p></div><button class="fcv3-button fcv3-primary" data-action="product-add">+ Add product</button></div>'+
          '<input class="fcv3-search" type="search" data-primary-search placeholder="Search loaded products…" value="'+esc(s.search||'')+'">'+
          '<div class="fcv3-table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Standalone prices</th><th>Status</th><th></th></tr></thead><tbody>'+(productRows||'<tr><td colspan="5">No products in this draft.</td></tr>')+'</tbody></table></div>'+
          (s.pages.products.hasMore&&s.pages.products.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="products">Load 50 more products</button>':'');
      }else if(s.page==='categories'){
        pageBody='<div class="fcv3-toolbar"><div><h3>Menu categories</h3><p>Parent categories define the customer and POS menu structure.</p></div><button class="fcv3-button fcv3-primary" data-action="category-add">+ Add category</button></div>'+
          '<div class="fcv3-category-grid">'+(categoryRows||'<p class="fcv3-empty">No menu categories in this draft.</p>')+'</div>'+
          (s.pages.categories.hasMore&&s.pages.categories.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="categories">Load 100 more categories</button>':'')+
          '<div class="fcv3-toolbar"><div><h3>Subcategories</h3><p>Each subcategory belongs to a parent menu category and filters the products beneath it.</p></div><button class="fcv3-button" data-action="subcategory-add">+ Add subcategory</button></div>'+
          '<div class="fcv3-table-wrap"><table><thead><tr><th>Subcategory</th><th>Parent category</th><th>Status</th><th></th></tr></thead><tbody>'+(subcategoryRows||'<tr><td colspan="4">No subcategories in this draft.</td></tr>')+'</tbody></table></div>'+
          (s.pages.subcategories.hasMore&&s.pages.subcategories.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="subcategories">Load 100 more subcategories</button>':'');
      }else if(s.page==='deals'){
        pageBody='<div class="fcv3-toolbar"><div><h3>Deals and offers</h3><p>Fixed bundle pricing, exact included variants, fixed quantities and supported schedules. No customer substitutions.</p></div><button class="fcv3-button fcv3-primary" data-action="deal-add">+ Create fixed deal</button></div>'+
          (s.pages.products.hasMore&&s.pages.products.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="products">Load 50 more products for deal components</button>':'')+
          (collectionHtml||'<p class="fcv3-empty">No deal collection yet. The first deal will create a Deals collection.</p>')+
          (s.pages.collections.hasMore&&s.pages.collections.cursor?'<button class="fcv3-button" data-action="load-more" data-kind="collections">Load 50 more deal collections</button>':'');
      }
      const pendingMediaHtml=pendingMediaList().length?
        '<div class="fcv3-warning fcv3-media-recovery" role="status"><strong>Image change needs verification ('+pendingMediaList().length+')</strong><p>A catalog image-reference command may already have reached the server. Verify this exact change before replacing that image. Ordinary failed uploads are cleaned automatically and do not occupy an image slot.</p>'+
        pendingMediaList().map(pending=>'<section class="fcv3-media-recovery-item"><strong>'+esc(pending.kind)+' · '+esc(pending.entity_id)+'</strong><small>'+esc(pending.stage)+' · '+esc(pending.path)+'</small>'+
          '<button type="button" class="fcv3-button" data-action="media-recover" data-path="'+esc(pending.path)+'"'+(s.mediaBusy?' disabled':'')+'>Verify image change</button></section>').join('')+'</div>':'';
      const pageFeedback=s.editor?'':((s.loading?'<div class="fcv3-notice" role="status">Loading bounded catalog records…</div>':'')+
        (s.error?'<div class="fcv3-error" role="alert">'+esc(s.error)+'</div>':'')+
        (s.mediaError?'<div class="fcv3-error" data-media-error role="alert" aria-live="assertive">'+esc(s.mediaError)+'</div>':'')+
        (s.notice?'<div class="fcv3-notice" role="status">'+esc(s.notice)+'</div>':'')+pendingMediaHtml);
      const editorFeedback=s.editor?((s.loading?'<div class="fcv3-notice" role="status">Refreshing catalog records…</div>':'')+
        (s.error?'<div class="fcv3-error" data-editor-error role="alert" aria-live="assertive">'+esc(s.error)+'</div>':'')+
        (s.mediaError?'<div class="fcv3-error" data-media-error role="alert" aria-live="assertive">'+esc(s.mediaError)+'</div>':'')+
        (s.notice?'<div class="fcv3-notice" data-editor-notice role="status">'+esc(s.notice)+'</div>':'')+pendingMediaHtml):'';
      el.innerHTML='<div class="fcv3-head"><div><span class="fcv3-kicker">SECURE CATALOG EDITOR</span><h2>'+title+'</h2><p>Changes use authenticated, revisioned and audited Admin/Owner commands. Every completed Save automatically publishes that exact catalog revision to the customer Website. POS uses the current published catalog and receives updates on its next catalog load.</p></div><div class="fcv3-head-actions"><span class="fcv3-revision">'+(s.revision==null?'Revision not loaded':'Draft revision '+s.revision)+'</span><button class="fcv3-button" data-action="refresh"'+(s.loading||s.saving?' disabled':'')+'>Refresh</button></div></div>'+
        sectionNav+pageFeedback+
        (s.partial&&!s.editor?'<div class="fcv3-warning">A deal operation stopped and may remain inactive. ID: '+esc(s.partial.id)+'. Inspect this exact draft record before retrying; do not create a replacement.</div>':'')+
        '<div class="fcv3-summary-grid"><article><small>Menu categories</small><strong>'+menuCategories.length+'</strong></article><article><small>Products loaded</small><strong>'+s.products.length+'</strong></article><article><small>Subcategories loaded</small><strong>'+s.subcategories.length+'</strong></article><article><small>Deals loaded</small><strong>'+s.deals.length+'</strong></article></div>'+pageBody+
        (s.editor?'<div class="fcv3-editor-overlay"><section class="fcv3-editor-shell fcv3-editor-modal" role="dialog" aria-modal="true" aria-labelledby="fcv3-editor-title"><div class="fcv3-editor-head"><div><span class="fcv3-kicker">UNPUBLISHED DRAFT</span><h3 id="fcv3-editor-title">'+editorTitle+'</h3></div><button type="button" class="fcv3-button fcv3-muted" data-action="editor-cancel" aria-label="Close editor without saving">Close</button></div>'+editorFeedback+(s.partial?'<div class="fcv3-warning">A deal operation stopped and may remain inactive. ID: '+esc(s.partial.id)+'. Inspect this exact draft record before retrying; do not create a replacement.</div>':'')+(s.editor.type==='branchAvailability'?productBranchAvailabilityForm():s.editor.type==='product'?productForm(s.editor.product):s.editor.type==='category'?categoryForm(s.editor.category):s.editor.type==='subcategory'?subcategoryForm(s.editor.subcategory):s.editor.type==='modifierGroup'?modifierGroupForm(s.editor.group,s.editor.modifiers):s.editor.type==='modifierAssignment'?modifierAssignmentForm(s.editor.group,s.editor.product,s.editor.assignment,s.editor.priceEntries):dealForm())+'</section></div>':'')+
        (s.detail?'<div class="fcv3-detail"><h3>Deal inspection</h3><strong>'+esc(s.detail.deal.title)+'</strong><small>'+esc(s.detail.deal.id)+'</small><div>'+s.detail.component_groups.filter(g=>g.group&&g.group.is_active).map(g=>'<p>'+esc(g.group.name_en)+' × '+g.group.min_units+' — '+(g.options[0]?esc(g.options[0].product_name_en)+' / '+esc(g.options[0].variant_label):'No option')+'</p>').join('')+'</div><button class="fcv3-button" data-action="deal-edit" data-id="'+esc(s.detail.deal.id)+'">Edit fixed deal</button> <button class="fcv3-button" data-action="detail-close">Close inspection</button></div>':'');
    }
    async function openProduct(p){
      const product=p?JSON.parse(JSON.stringify(p)):{product_kind:'STANDARD',variants:[],modifier_group_ids:[]};
      s.editor={type:'product',product,modifierSetupAvailable:!p||!p.id,
        productSchedule:{enabled:false,id:null,assignmentId:null,name:(product.name_en||'Product')+' availability',
          timezone:'Asia/Karachi',weekly_windows:[],one_off_windows:[],existingWindows:[],branchAssignments:[],available:!p||!p.id}};
      s.editorRevision=s.revision;s.notice=null;s.error=null;render();
      if(!p||!p.id)return;
      const expectedRevision=s.revision,notices=[];
      try{
        const result=await request(READ.modifierAssignments,{product_id:p.id},false);
        if(!isObj(result)||result.ok===false||result.product_id!==p.id||!Array.isArray(result.items)||
           result.draft_revision!==expectedRevision||s.revision!==expectedRevision)
          throw Error('The product modifier assignment list is incomplete or out of date.');
        product.modifier_group_ids=result.items
          .filter(item=>item&&item.is_active===true&&item.modifier_group&&item.modifier_group.is_active===true)
          .map(item=>item.modifier_group.id);
        s.editor.modifierSetupAvailable=true;
      }catch(error){
        s.editor.modifierSetupAvailable=false;
        notices.push('Existing modifier assignments could not be verified. Refresh before editing add-ons; this save will be blocked to protect the current setup.');
      }
      try{
        const result=await request(READ.productScheduleAssignment,{product_id:p.id},false);
        if(!isObj(result)||result.ok===false||result.product?.id!==p.id||!Array.isArray(result.assignments)||
           result.draft_revision!==expectedRevision||s.revision!==expectedRevision)
          throw Error('The product schedule assignment list is incomplete or out of date.');
        const assignments=result.assignments;
        const global=assignments.find(item=>item&&item.branch_id===null&&item.is_active===true)||null;
        const branchAssignments=assignments.filter(item=>item&&item.branch_id!==null&&item.is_active===true);
        if(global){
          const detail=await request(READ.scheduleDetail,{schedule_set_id:global.schedule_set_id},false);
          if(!isObj(detail)||detail.ok===false||detail.schedule_set?.id!==global.schedule_set_id||
             !Array.isArray(detail.windows)||detail.draft_revision!==expectedRevision)
            throw Error('The saved product schedule windows could not be read at the current catalog revision.');
          const grouped=groupDealScheduleWindows(detail.windows);
          s.editor.productSchedule={enabled:true,id:global.schedule_set_id,assignmentId:global.id,
            name:detail.schedule_set.name,timezone:detail.schedule_set.timezone,
            weekly_windows:grouped.weekly_windows,one_off_windows:grouped.one_off_windows,
            existingWindows:detail.windows,branchAssignments,available:true};
        }else{
          s.editor.productSchedule={enabled:false,id:null,assignmentId:null,name:(product.name_en||'Product')+' availability',
            timezone:'Asia/Karachi',weekly_windows:[],one_off_windows:[],existingWindows:[],branchAssignments,available:true};
        }
        if(branchAssignments.length)notices.push('Branch-specific schedules are preserved; this editor changes only the restaurant-wide schedule.');
      }catch(error){
        s.editor.productSchedule={...s.editor.productSchedule,available:false};
        notices.push('Product time scheduling is read-only because its saved schedule could not be verified. Other product settings can still be edited.');
      }
      s.editorRevision=s.revision;s.notice=notices.join(' ');render();
    }
    function openDeal(){
      if(!s.products.some(p=>p.is_active!==false&&p.variants.some(v=>v.is_active!==false))){s.error='Add active products and variants before creating a deal.';render();return;}
      s.editor={type:'deal'};s.dealRecord=null;s.editorRevision=s.revision;s.components=[{display_name:'Included item',quantity:1,allow_repeat_option:false,max_units_per_option:null,options:[{}]}];s.dealDraft={deal_type:'FIXED_BUNDLE',title:'',description_en:'',base_price:'',sort_order:s.deals.length+1,is_active:true,is_available:true,schedule:{enabled:false,id:null,name:'',timezone:'Asia/Karachi',weekly_windows:[],one_off_windows:[],existingWindows:[]}};s.notice=null;s.error=null;s.partial=null;render();
    }
    async function openDealEdit(dealId,expectedTitle){
      if(s.editorLoadingDealId)return;
      const selectedId=String(dealId||'').trim(),card=s.deals.find(item=>item.id===selectedId);
      if(!selectedId||!card)throw Error('The selected deal card could not be matched to a loaded deal ID.');
      const title=String(expectedTitle||card.title||'');
      if(!title||title!==card.title)throw Error('The selected deal title does not match its deal card. Refresh and reopen it.');
      s.editorLoadingDealId=selectedId;s.editor=null;s.dealDraft=null;s.components=[];s.detail=null;s.notice=null;s.error=null;s.partial=null;render();
      try{
        const detail=await read(READ.dealDetail,{deal_id:selectedId});
        assertDealIdentity(detail,selectedId,title);
        const assignment=(detail.schedule_assignments||[]).find(item=>item.is_active===true&&item.branch_id===null);
        const scheduleDetail=assignment?await read(READ.scheduleDetail,{schedule_set_id:assignment.schedule_set_id}):null;
        const draft=buildFixedDealEditDraft(detail,s.schedules,scheduleDetail,selectedId,title);
        if(s.editorLoadingDealId!==selectedId)return;
        s.editor={type:'deal',deal:true};s.dealRecord=detail.deal;s.editorRevision=s.revision;s.components=draft.components;
        s.dealDraft={...draft.dealDraft,deal_type:draft.dealDraft.schedule&&draft.dealDraft.schedule.enabled?'TIME_LIMITED_BUNDLE':'FIXED_BUNDLE'};
      }finally{
        if(s.editorLoadingDealId===selectedId)s.editorLoadingDealId=null;
        render();
      }
    }
    async function ensureDealCollection(){
      let categories=s.categories.filter(c=>c.category_kind==='deal');
      if(categories.length>1)throw Error('Multiple deal categories exist. Resolve the duplicate categories before creating a deal.');
      let cat=categories[0]||null;
      if(cat&&cat.name_en!=='Deals')throw Error('An existing deal category has a different name. Review it instead of creating a second Deals category.');
      if(!cat){
        const created=await write(WRITE.category,{category_kind:'deal',name_en:'Deals',name_ur:null,sort_order:90,is_active:true});
        await refresh();cat=s.categories.find(c=>c.id===created.entity_id);
      }else if(!cat.is_active){
        await write(WRITE.category,{id:cat.id,category_kind:'deal',name_en:cat.name_en,name_ur:cat.name_ur??null,sort_order:cat.sort_order,is_active:true});
        await refresh();cat=s.categories.find(c=>c.id===cat.id);
      }
      if(!cat||cat.is_active!==true)throw Error('Active Deals category could not be verified.');
      let collections=s.collections.filter(c=>c.category_id===cat.id);
      if(collections.length>1)throw Error('Multiple Deals collections exist for this category. Resolve the duplicates before creating a deal.');
      let col=collections[0]||null;
      if(col&&col.name_en!=='Deals')throw Error('An existing deal collection has a different name. Review it instead of creating another.');
      if(!col){
        const created=await write(WRITE.collection,{category_id:cat.id,name_en:'Deals',name_ur:null,sort_order:0,is_active:true,schedule_set_id:null});
        await refresh();col=s.collections.find(c=>c.id===created.entity_id);
      }else if(!col.is_active){
        await write(WRITE.collection,{id:col.id,category_id:cat.id,name_en:col.name_en,name_ur:col.name_ur??null,
          sort_order:col.sort_order,is_active:true,schedule_set_id:col.schedule_set_id??null});
        await refresh();col=s.collections.find(c=>c.id===col.id);
      }
      if(!col||col.is_active!==true)throw Error('Active Deals collection could not be verified.');
      return col;
    }
    async function persistDealSchedule(dealId,dealForm,scheduleDraft,currentSchedule){
      const priorAssignment=currentSchedule&&currentSchedule.assignmentId?currentSchedule.assignmentId:null;
      const priorScheduleId=currentSchedule&&currentSchedule.id?currentSchedule.id:null;
      if(!scheduleDraft.enabled){
        if(priorAssignment)await write(WRITE.assignment,{id:priorAssignment,deal_id:dealId,branch_id:null,schedule_set_id:priorScheduleId,is_active:false});
        return null;
      }
      const windows=scheduleDraft.windows.map(window=>({
        window_kind:window.window_kind,weekday_iso:window.weekday_iso,
        local_start:window.local_start,local_end:window.local_end,is_all_day:window.is_all_day,
        starts_at:window.starts_at,ends_at:window.ends_at,effective_from:window.effective_from,effective_to:window.effective_to
      }));
      const saved=await write(WRITE.schedule,{
        name:text((String(dealForm.title||'Deal').slice(0,108)+' availability'),120,'Schedule name',true),
        timezone:'Asia/Karachi',is_active:true,windows,remove_window_ids:[]
      });
      const scheduleId=saved&&saved.entity_id;
      if(!UUID_RE.test(String(scheduleId||'')))throw Error('The new deal schedule ID was not returned. Inspect the draft before retrying.');
      const detail=await read(READ.scheduleDetail,{schedule_set_id:scheduleId});
      if(!verifyScheduleReadback(detail,{id:scheduleId,windows}))throw Error('The custom schedule did not match its database read-back.');
      await write(WRITE.assignment,{...(priorAssignment?{id:priorAssignment}:{}),deal_id:dealId,branch_id:null,schedule_set_id:scheduleId,is_active:true});
      return scheduleId;
    }
    async function createDeal(form,scheduleDraft){
      const title=text(form.title,160,'Deal title',true),desc=text(form.description_en,3000,'Description',false),base=amount(form.base_price,'Deal base price',true);
      const sortOrder=Number(form.sort_order);if(!Number.isSafeInteger(sortOrder)||sortOrder<0)throw Error('Deal display order must be a non-negative whole number.');
      const groups=buildFixedComponentGroups(s.components);
      const collection=await ensureDealCollection();
      let dealId=null,dealVariantId=null;
      try{
        const created=await write(WRITE.deal,{collection_id:collection.id,title,description_en:desc,featured:false,sort_order:sortOrder,is_active:false,is_available:true,
          variants:[{variant_key:'BUNDLE',label_en:title,label_ur:null,pricing_mode:'FIXED_BUNDLE',base_price:base,sort_order:1,is_active:false}]});
        dealId=created.entity_id;if(!dealId)throw Error('Deal ID was not returned. Do not retry without inspecting the draft.');
        const before=await read(READ.dealDetail,{deal_id:dealId});
        if(!Array.isArray(before.variants)||before.variants.length!==1)throw Error('New deal variant could not be verified.');
        dealVariantId=before.variants[0].variant.id;
        await write(WRITE.components,{deal_id:dealId,groups:groups.groups});
        const detail=await read(READ.dealDetail,{deal_id:dealId});
        const mapped=buildIncludedMappings(detail);
        if(mapped.deal_variant_id!==dealVariantId)throw Error('Deal variant identity changed during component setup.');
        await write(WRITE.mappings,{deal_id:dealId,deal_variant_id:dealVariantId,options:mapped.options});
        const scheduleId=scheduleDraft&&scheduleDraft.enabled?await persistDealSchedule(dealId,form,scheduleDraft,null):null;
        const beforeActivation=await read(READ.dealDetail,{deal_id:dealId});
        verifyFixedDealDetail(beforeActivation,{dealId,title,basePrice:base,sortOrder,components:s.components,scheduleId,active:false});
        await write(WRITE.deal,{id:dealId,title,description_en:desc,is_active:true,is_available:true,
          variants:[{id:dealVariantId,variant_key:'BUNDLE',label_en:title,label_ur:null,pricing_mode:'FIXED_BUNDLE',base_price:base,sort_order:1,is_active:true}]});
        const afterActivation=await read(READ.dealDetail,{deal_id:dealId});
        s.dealRecord=afterActivation.deal;
        verifyFixedDealDetail(afterActivation,{dealId,title,basePrice:base,sortOrder,components:s.components,scheduleId,active:true});
        s.partial=null;s.editor=null;s.notice='Fixed deal saved and read-back verified. Burger groups allow only the configured customer choices; every component uses INCLUDED pricing.';await refresh();
      }catch(error){if(dealId)s.partial={id:dealId,variantId:dealVariantId};throw error;}
    }
    async function editDeal(form,submittedDealId,submittedSchedule){
      const dealId=s.dealDraft&&s.dealDraft.id;
      if(!dealId)throw Error('The deal ID is missing. Reopen the deal before saving.');
      if(submittedDealId!==dealId)throw Error('The submitted deal ID does not match the deal currently open in the editor. No changes were made.');
      const latest=await read(READ.dealDetail,{deal_id:dealId});
      assertDealIdentity(latest,dealId);
      if(Number.isSafeInteger(s.editorRevision)&&s.revision!==s.editorRevision)
        throw Error('This catalog changed while the deal editor was open. Reload the deal before saving; no edit was made.');
      const assignmentBefore=(latest.schedule_assignments||[]).find(item=>item.is_active===true&&item.branch_id===null);
      const scheduleDetailBefore=assignmentBefore?await read(READ.scheduleDetail,{schedule_set_id:assignmentBefore.schedule_set_id}):null;
      const currentDraft=buildFixedDealEditDraft(latest,s.schedules,scheduleDetailBefore,dealId);
      const unchangedComponents=sameFixedDealComponents(currentDraft.components,s.components);
      const currentSchedule=currentDraft.dealDraft.schedule;
      const currentScheduleWindows=currentSchedule.enabled
        ?normalizeDealScheduleDraft(currentSchedule.weekly_windows,currentSchedule.one_off_windows,currentSchedule.existingWindows).windows:[];
      const unchangedSchedule=sameDealSchedule(currentScheduleWindows,submittedSchedule.windows,submittedSchedule.enabled,currentSchedule.enabled);
      if(!unchangedComponents)validateFixedDealComponentChoices(s.components);
      const base=amount(form.base_price,'Deal base price',true);
      const title=text(form.title,160,'Deal title',true);
      const desc=text(form.description_en,3000,'Description',false);
      const sortOrder=Number(form.sort_order);if(!Number.isSafeInteger(sortOrder)||sortOrder<0)throw Error('Deal display order must be a non-negative whole number.');
      const isAvailable=form.is_available===true;
      const shouldBeActive=form.is_active===true;
      const variant=latest.variants[0].variant;
      if(unchangedComponents&&unchangedSchedule){
        await write(WRITE.deal,{
          id:dealId,title,description_en:desc,sort_order:sortOrder,is_active:shouldBeActive,is_available:isAvailable,
          variants:[{id:variant.id,variant_key:variant.variant_key,label_en:title,
            label_ur:variant.label_ur??null,pricing_mode:'FIXED_BUNDLE',base_price:base,
            sort_order:variant.sort_order,is_active:shouldBeActive}]
        });
        const verified=await read(READ.dealDetail,{deal_id:dealId});
        verifyFixedDealDetail(verified,{
          basePrice:base,sortOrder,components:currentDraft.components,
          dealId,title,scheduleId:currentDraft.dealDraft.scheduleId,active:shouldBeActive,isAvailable
        });
        s.partial=null;s.editor=null;s.editorRevision=null;
        s.notice='Deal details saved and verified. Existing included products, quantities and schedule were preserved.';
        await refresh();
        return;
      }
      const groups=unchangedComponents?null:buildFixedComponentGroups(s.components,latest.component_groups);
      let stage='deactivate';
      try{
        await write(WRITE.deal,{
          id:dealId,title,description_en:desc,sort_order:sortOrder,is_active:false,is_available:isAvailable,
          variants:[{id:variant.id,variant_key:variant.variant_key,label_en:title,
            label_ur:variant.label_ur??null,pricing_mode:'FIXED_BUNDLE',base_price:base,
            sort_order:variant.sort_order,is_active:false}]
        });
        if(!unchangedComponents){
          stage='components';
          await write(WRITE.components,{deal_id:dealId,groups:groups.groups});
          stage='mappings';
          const afterComponents=await read(READ.dealDetail,{deal_id:dealId});
          const mapped=buildIncludedMappings(afterComponents);
          await write(WRITE.mappings,{deal_id:dealId,deal_variant_id:variant.id,options:mapped.options});
        }
        stage='schedule';
        const scheduleId=unchangedSchedule?currentSchedule.id:await persistDealSchedule(dealId,{...form,title},submittedSchedule,currentSchedule);
        stage='pre-activation verification';
        const beforeActivation=await read(READ.dealDetail,{deal_id:dealId});
        verifyFixedDealDetail(beforeActivation,{
          basePrice:base,sortOrder,components:unchangedComponents?currentDraft.components:s.components,
          dealId,title,scheduleId,active:false,isAvailable
        });
        stage='restore activation state';
        await write(WRITE.deal,{
          id:dealId,title,description_en:desc,sort_order:sortOrder,is_active:shouldBeActive,is_available:isAvailable,
          variants:[{id:variant.id,variant_key:variant.variant_key,label_en:title,
            label_ur:variant.label_ur??null,pricing_mode:'FIXED_BUNDLE',base_price:base,
            sort_order:variant.sort_order,is_active:shouldBeActive}]
        });
        const finalDetail=await read(READ.dealDetail,{deal_id:dealId});
        verifyFixedDealDetail(finalDetail,{
          basePrice:base,sortOrder,components:unchangedComponents?currentDraft.components:s.components,
          dealId,title,scheduleId,active:shouldBeActive,isAvailable
        });
        s.partial=null;s.editor=null;s.editorRevision=null;
        s.notice='Fixed deal changes saved, read back and verified. Removed components are inactive; all active components remain INCLUDED with zero surcharge.';
        await refresh();
      }catch(error){
        s.partial={id:dealId,variantId:variant.id,editStage:stage};
        throw new Error((error&&error.message||'Deal edit failed.')+' The deal may remain inactive at stage "'+stage+'". Inspect this exact deal before retrying; do not create a replacement.');
      }
    }
    function readDealSchedule(form,dealDraft){
      const enabled=form.querySelector('[name="schedule_enabled"]')?.checked===true;
      if(!enabled)return {enabled:false,id:dealDraft&&dealDraft.scheduleId||null,windows:[],remove_window_ids:[]};
      const weeklyGroups=Array.from(form.querySelectorAll('[data-schedule-window]')).map(row=>({
        days:Array.from(row.querySelectorAll('[data-schedule-day]:checked')).map(input=>Number(input.value)),
        local_start:row.querySelector('[data-field="local_start"]').value,
        local_end:row.querySelector('[data-field="local_end"]').value,
        is_all_day:row.querySelector('[data-field="is_all_day"]').checked,
        effective_from:row.querySelector('[data-field="effective_from"]').value,
        effective_to:row.querySelector('[data-field="effective_to"]').value,
        window_ids:(()=>{try{return JSON.parse(row.querySelector('[data-field="schedule_window_ids"]').value||'{}');}catch(_){throw Error('A saved schedule window could not be read.');}})()
      }));
      const oneOffGroups=Array.from(form.querySelectorAll('[data-schedule-oneoff]')).map(row=>({
        id:row.querySelector('[data-field="schedule_window_id"]').value||null,
        starts_at:row.querySelector('[data-field="starts_at"]').value,
        ends_at:row.querySelector('[data-field="ends_at"]').value
      }));
      const existing=dealDraft&&dealDraft.schedule&&Array.isArray(dealDraft.schedule.existingWindows)?dealDraft.schedule.existingWindows:[];
      const normalized=normalizeDealScheduleDraft(weeklyGroups,oneOffGroups,existing);
      return {enabled:true,id:dealDraft&&dealDraft.scheduleId||null,
        name:(dealDraft&&dealDraft.schedule&&dealDraft.schedule.name)||((form.querySelector('[name="title"]').value.trim()||'Deal')+' availability'),
        timezone:'Asia/Karachi',windows:normalized.windows,remove_window_ids:normalized.remove_window_ids};
    }
    function verifyScheduleReadback(detail,expected){
      if(!isObj(detail)||!isObj(detail.schedule_set)||!Array.isArray(detail.windows)||
         detail.schedule_set.id!==expected.id||detail.schedule_set.timezone!=='Asia/Karachi'||
         detail.windows.length!==expected.windows.length)throw Error('The saved deal schedule could not be read back completely.');
      return sameDealSchedule(detail.windows,expected.windows,true,true);
    }
    function readVariantRows(form){
      return Array.from(form.querySelectorAll('[data-variant-row]')).map(row=>({
        id:row.querySelector('[data-field="id"]')?.value||undefined,
        size_key:row.querySelector('[data-field="size_key"]').value,
        size_label:row.querySelector('[data-field="size_label"]').value,
        variant_kind:row.querySelector('[data-field="variant_kind"]').value,
        price:row.querySelector('[data-field="price"]').value,
        pack_quantity:row.querySelector('[data-field="pack_quantity"]').value,
        pack_unit:row.querySelector('[data-field="pack_unit"]').value,
        is_standalone_sellable:row.querySelector('[data-field="standalone"]').checked,
        is_active:row.querySelector('[data-field="variant_active"]').checked,
        is_available:row.querySelector('[data-field="variant_available"]').checked,
        drink_option_id:row.querySelector('[data-field="drink_option_id"]')?.value||undefined,
        drink_display_name:row.querySelector('[data-field="drink_display_name"]')?.value||'',
        drink_display_name_ur:row.querySelector('[data-field="drink_display_name_ur"]')?.value||'',
        drink_volume_key:row.querySelector('[data-field="drink_volume_key"]')?.value||'',
        drink_volume_ml:row.querySelector('[data-field="drink_volume_ml"]')?.value||'',
        drink_option_active:row.querySelector('[data-field="drink_option_active"]')?.checked!==false
      }));
    }
    function readProductScheduleDraft(form,productSchedule={},validate=true){
      const enabled=form.querySelector('[name="product_schedule_enabled"]')?.checked===true;
      if(!enabled)return {enabled:false,current:productSchedule||{},windows:[]};
      const weekly=Array.from(form.querySelectorAll('[data-schedule-window]')).map(row=>({
        days:Array.from(row.querySelectorAll('[data-schedule-day]:checked')).map(input=>Number(input.value)),
        local_start:row.querySelector('[data-field="local_start"]').value,
        local_end:row.querySelector('[data-field="local_end"]').value,
        is_all_day:row.querySelector('[data-field="is_all_day"]').checked,
        effective_from:row.querySelector('[data-field="effective_from"]').value,
        effective_to:row.querySelector('[data-field="effective_to"]').value,
        window_ids:(()=>{try{return JSON.parse(row.querySelector('[data-field="schedule_window_ids"]').value||'{}');}catch(_){throw Error('A saved product schedule window could not be read.');}})()
      }));
      const oneOff=Array.from(form.querySelectorAll('[data-schedule-oneoff]')).map(row=>({
        id:row.querySelector('[data-field="schedule_window_id"]').value||null,
        starts_at:row.querySelector('[data-field="starts_at"]').value,
        ends_at:row.querySelector('[data-field="ends_at"]').value
      }));
      if(!validate)return {enabled:true,current:productSchedule||{},weekly_windows:weekly,one_off_windows:oneOff};
      const existing=productSchedule&&Array.isArray(productSchedule.existingWindows)?productSchedule.existingWindows:[];
      const normalized=normalizeDealScheduleDraft(weekly,oneOff,existing);
      return {enabled:true,current:productSchedule||{},windows:normalized.windows,remove_window_ids:normalized.remove_window_ids};
    }
    function readProductModifierGroupIds(form){
      return Array.from(form.querySelectorAll('[data-product-modifier]:checked')).map(input=>input.value);
    }
    function syncSavedProductIdentity(form,saved){
      const record=saved&&saved.record,product=record&&record.product,variants=record&&record.variants;
      if(!isObj(product)||!UUID_RE.test(String(product.id||''))||!Array.isArray(variants))
        throw Error('The product save response did not include its product and exact variant identities.');
      let idField=form.querySelector('input[name="id"]');
      if(!idField){idField=document.createElement('input');idField.type='hidden';idField.name='id';form.insertBefore(idField,form.firstChild);}
      idField.value=product.id;
      for(const row of Array.from(form.querySelectorAll('[data-variant-row]'))){
        const key=row.querySelector('[data-field="size_key"]')?.value;
        const variant=variants.find(item=>item&&item.size_key===key);
        if(!variant||!UUID_RE.test(String(variant.id||'')))throw Error('A saved product option could not be matched to its exact database variant.');
        let id=row.querySelector('[data-field="id"]');
        if(!id){id=document.createElement('input');id.type='hidden';id.dataset.field='id';row.insertBefore(id,row.firstChild);}
        id.value=variant.id;
      }
      s.editor.product={...product,variants,modifier_group_ids:readProductModifierGroupIds(form)};
      s.editorRevision=s.revision;
      return {product,variants};
    }
    function refreshPendingProductRevision(){
      if(s.editor&&s.editor.pendingProduct)s.editor.pendingProduct.revision=s.revision;
      if(s.editorRevision!==null)s.editorRevision=s.revision;
    }
    async function saveProductDrinkOptions(form,product,variants,kind){
      const isDrink=kind==='DRINK'||kind==='SHAKE',rows=readVariantRows(form);
      const byKey=new Map(rows.map(row=>[row.size_key,row]));
      const variantIds=new Set((variants||[]).map(v=>v.id)),changed=[];
      for(let index=0;index<(variants||[]).length;index++){
        const variant=variants[index],row=byKey.get(variant.size_key);
        if(!row)throw Error('A saved product variant is missing its drink-size form data.');
        const current=s.drinkOptions.find(item=>item&&item.product_variant_id===variant.id)||null;
        if(isDrink&&row.drink_option_active!==false&&variant.is_active!==false){
          const displayName=text(row.drink_display_name||variant.size_label,80,'Drink size name',true);
          const volumeKey=text(row.drink_volume_key||variant.size_key,32,'Volume key',true).toUpperCase();
          const volumeText=String(row.drink_volume_ml??'').trim();
          const volumeMl=volumeText===''?null:Number(volumeText);
          if(volumeMl!==null&&(!Number.isSafeInteger(volumeMl)||volumeMl<1))throw Error(displayName+' needs a positive whole-number volume in millilitres.');
          const saved=await write(WRITE.drinkOption,{
            ...(current?{id:current.id}:{}),product_variant_id:variant.id,display_name:displayName,
            display_name_ur:text(row.drink_display_name_ur,80,'Urdu drink size name',false)||null,
            volume_key:volumeKey,volume_ml:volumeMl,is_active:true,sort_order:index+1
          });
          if(!saved.entity_id)throw Error('Drink size save response is incomplete for '+displayName+'.');
          changed.push(variant.id);refreshPendingProductRevision();
        }else if(current&&current.is_active===true){
          const saved=await write(WRITE.drinkOption,{
            id:current.id,product_variant_id:variant.id,display_name:current.display_name,
            display_name_ur:current.display_name_ur??null,volume_key:current.volume_key,
            volume_ml:current.volume_ml??null,is_active:false,sort_order:Number(current.sort_order)||index+1
          });
          if(!saved.entity_id)throw Error('Existing drink size could not be safely deactivated.');
          changed.push(variant.id);refreshPendingProductRevision();
        }
      }
      if(!isDrink){
        for(const current of s.drinkOptions.filter(item=>item&&item.is_active===true&&variantIds.has(item.product_variant_id))){
          const saved=await write(WRITE.drinkOption,{
            id:current.id,product_variant_id:current.product_variant_id,display_name:current.display_name,
            display_name_ur:current.display_name_ur??null,volume_key:current.volume_key,
            volume_ml:current.volume_ml??null,is_active:false,sort_order:Number(current.sort_order)||1
          });
          if(!saved.entity_id)throw Error('An existing drink size could not be safely deactivated.');
          changed.push(current.product_variant_id);refreshPendingProductRevision();
        }
      }
      if(changed.length){
        const readback=await readAllPages(READ.drinkOptions,50,s.revision);
        s.drinkOptions=readback.items;
        for(const variantId of new Set(changed)){
          const variant=variants.find(item=>item.id===variantId);
          const row=variant&&byKey.get(variant.size_key);
          const stored=s.drinkOptions.find(item=>item.product_variant_id===variantId);
          if(!stored)throw Error('Drink size metadata was not returned in read-back.');
          const shouldBeActive=isDrink&&row&&row.drink_option_active!==false;
          if(stored.is_active!==!!shouldBeActive)throw Error('Drink size active status failed read-back verification.');
          if(shouldBeActive&&(stored.display_name!==String(row.drink_display_name||variant.size_label).trim()||
             stored.volume_key!==String(row.drink_volume_key||variant.size_key).trim().toUpperCase()||
             (stored.volume_ml==null?null:Number(stored.volume_ml))!==(String(row.drink_volume_ml??'').trim()===''?null:Number(row.drink_volume_ml))))
            throw Error('Drink size details did not match the exact values just saved.');
        }
      }
    }
    async function saveProductModifierAssignments(form,product){
      const selected=new Set(readProductModifierGroupIds(form));
      const current=await request(READ.modifierAssignments,{product_id:product.id},false);
      if(!isObj(current)||current.ok===false||current.product_id!==product.id||
         !Array.isArray(current.items)||current.draft_revision!==s.revision)
        throw Error('Current modifier assignments could not be read at the latest product revision.');
      for(const group of s.modifierGroups.filter(item=>item&&item.is_active===true&&item.standalone_only===true)){
        const assignment=current.items.find(item=>item&&item.modifier_group&&item.modifier_group.id===group.id)||null;
        const shouldBeActive=selected.has(group.id);
        if((assignment&&assignment.is_active===true)===shouldBeActive)continue;
        const payload=buildModifierAssignmentPayload({
          product,group,assignment,is_active:shouldBeActive,
          sort_order:assignment?assignment.sort_order:group.sort_order,
          priceEntries:modifierPriceEntries(group,product,assignment)
        });
        const saved=await write(WRITE.modifierAssignment,payload);
        if(!isObj(saved.record))throw Error('Modifier assignment save response is incomplete for '+group.name_en+'.');
        verifyModifierAssignmentReadback(saved.record,payload);
        refreshPendingProductRevision();
      }
      const readback=await request(READ.modifierAssignments,{product_id:product.id},false);
      if(!isObj(readback)||readback.ok===false||readback.product_id!==product.id||
         !Array.isArray(readback.items)||readback.draft_revision!==s.revision)
        throw Error('Modifier assignments could not be read back at the final product revision.');
      for(const group of s.modifierGroups.filter(item=>item&&item.is_active===true&&item.standalone_only===true)){
        const stored=readback.items.find(item=>item&&item.modifier_group&&item.modifier_group.id===group.id);
        if(selected.has(group.id)&&(!stored||stored.is_active!==true))throw Error('The '+group.name_en+' group was not attached to this product.');
        if(!selected.has(group.id)&&stored&&stored.is_active===true)throw Error('The '+group.name_en+' group remained attached when it was unchecked.');
      }
      s.modifierAssignments=readback.items;s.modifierProduct=product;s.modifierContextRevision=s.revision;
    }
    async function persistProductSchedule(form,product){
      const current=s.editor&&s.editor.productSchedule||{enabled:false,available:false,existingWindows:[]};
      if(current.available===false)return;
      const submitted=readProductScheduleDraft(form,current,true);
      const currentWindows=current.enabled
        ?normalizeDealScheduleDraft(current.weekly_windows||[],current.one_off_windows||[],current.existingWindows||[]).windows:[];
      if(sameDealSchedule(currentWindows,submitted.windows,submitted.enabled,current.enabled===true))return;
      if(!submitted.enabled){
        if(current.assignmentId){
          const saved=await write(WRITE.productScheduleAssignment,{
            id:current.assignmentId,product_id:product.id,branch_id:null,
            schedule_set_id:current.id,is_active:false
          });
          if(!saved.entity_id)throw Error('The previous product schedule could not be disabled.');
          refreshPendingProductRevision();
        }
        s.editor.productSchedule={...current,enabled:false};
        return;
      }
      const windows=submitted.windows.map(window=>({
        window_kind:window.window_kind,weekday_iso:window.weekday_iso,local_start:window.local_start,local_end:window.local_end,
        is_all_day:window.is_all_day,starts_at:window.starts_at,ends_at:window.ends_at,
        effective_from:window.effective_from,effective_to:window.effective_to
      }));
      const timezone=current.timezone||'Asia/Karachi';
      const savedSet=await write(WRITE.schedule,{
        name:text(String(product.name_en||'Product').slice(0,108)+' availability',120,'Schedule name',true),
        timezone,is_active:true,windows,remove_window_ids:[]
      });
      const scheduleId=savedSet&&savedSet.entity_id;
      if(!UUID_RE.test(String(scheduleId||'')))throw Error('The product schedule ID was not returned.');
      refreshPendingProductRevision();
      const detail=await request(READ.scheduleDetail,{schedule_set_id:scheduleId},false);
      if(!isObj(detail)||detail.ok===false||detail.schedule_set?.id!==scheduleId||
         !Array.isArray(detail.windows)||detail.draft_revision!==s.revision||
         !verifyScheduleReadback(detail,{id:scheduleId,windows}))
        throw Error('Product schedule did not match the exact saved windows.');
      const assignment=await write(WRITE.productScheduleAssignment,{
        ...(current.assignmentId?{id:current.assignmentId}:{}),product_id:product.id,branch_id:null,
        schedule_set_id:scheduleId,is_active:true
      });
      if(!assignment.entity_id)throw Error('Product schedule assignment did not return an identity.');
      refreshPendingProductRevision();
      const readback=await request(READ.productScheduleAssignment,{product_id:product.id},false);
      if(!isObj(readback)||readback.ok===false||readback.product?.id!==product.id||
         !Array.isArray(readback.assignments)||readback.draft_revision!==s.revision)
        throw Error('Product schedule assignment could not be read back.');
      const linked=readback.assignments.filter(item=>item&&item.branch_id===null&&item.is_active===true);
      if(linked.length!==1||linked[0].schedule_set_id!==scheduleId)throw Error('Product schedule link did not match the selected product.');
      const grouped=groupDealScheduleWindows(detail.windows);
      s.editor.productSchedule={enabled:true,id:scheduleId,assignmentId:linked[0].id,
        name:detail.schedule_set.name,timezone:detail.schedule_set.timezone,
        weekly_windows:grouped.weekly_windows,one_off_windows:grouped.one_off_windows,
        existingWindows:detail.windows,branchAssignments:current.branchAssignments||[],available:true};
    }
    async function submit(form){
      const fd=new FormData(form),type=form.dataset.form;
      if(Number.isSafeInteger(s.editorRevision)&&s.revision!==s.editorRevision)
        throw Error('The catalog changed while this editor was open. Close and reopen it before saving.');
      if(type==='branchAvailability'){await saveBranchAvailability(form);return;}
      if(type==='modifierGroup'){await saveModifierGroup(form);return;}
      if(type==='modifierAssignment'){await saveModifierAssignment(form);return;}
      if(type==='category'){
        await write(WRITE.category,{
          ...(fd.get('id')?{id:fd.get('id')}:{}),
          category_kind:fd.get('category_kind'),
          name_en:text(fd.get('name_en'),120,'Category name',true),
          name_ur:text(fd.get('name_ur'),120,'Urdu name',false),
          sort_order:Number(fd.get('sort_order')||0),
          is_active:fd.get('id')?fd.has('is_active'):true
        });
        s.editor=null;s.editorRevision=null;s.notice='Category saved to the unpublished menu draft.';await refresh();return;
      }
      if(type==='subcategory'){
        await write(WRITE.subcategory,{...(fd.get('id')?{id:fd.get('id')}:{}),category_id:text(fd.get('category_id'),64,'Parent category',true),name_en:text(fd.get('name_en'),120,'Subcategory name',true),name_ur:text(fd.get('name_ur'),120,'Urdu name',false),sort_order:Number(fd.get('sort_order')||0),is_active:fd.get('id')?fd.has('is_active'):true});
        s.editor=null;s.editorRevision=null;s.notice='Subcategory saved to the unpublished menu draft.';await refresh();return;
      }
      if(type==='product'){
        if(fd.get('id')&&s.editor&&s.editor.modifierSetupAvailable!==true)
          throw Error('Existing modifier assignments are not verified. Refresh and reopen this product before saving so add-ons are not accidentally detached.');
        const kind=text(fd.get('product_kind')||'STANDARD',20,'Product type',true).toUpperCase();
        const values={id:fd.get('id')||undefined,product_kind:kind,category_id:fd.get('category_id'),
          subcategory_id:fd.get('subcategory_id'),name_en:fd.get('name_en'),name_ur:fd.get('name_ur'),
          description_en:fd.get('description_en'),description_ur:fd.get('description_ur'),
          sort_order:Number(fd.get('sort_order')||0),featured:fd.has('featured'),is_active:fd.has('is_active'),
          is_available:fd.has('is_available'),variants:readVariantRows(form)};
        const payload=normalizeProductDraft(values);
        let productRecord,variants;
        const pending=s.editor&&s.editor.pendingProduct;
        if(pending&&pending.revision===s.revision&&JSON.stringify(pending.payload)===JSON.stringify(payload)){
          productRecord=pending.product;variants=pending.variants;
        }else{
          const saved=await write(WRITE.product,payload);
          const adopted=syncSavedProductIdentity(form,saved);
          productRecord=adopted.product;variants=adopted.variants;
          const retryValues={...values,id:productRecord.id,variants:readVariantRows(form)};
          const retryPayload=normalizeProductDraft(retryValues);
          s.editor.pendingProduct={payload:retryPayload,product:productRecord,variants,revision:s.revision};
          s.editorRevision=s.revision;
        }
        if(!productRecord||!productRecord.id)throw Error('Product save did not return its saved product record.');
        await saveProductDrinkOptions(form,productRecord,variants,kind);
        await saveProductModifierAssignments(form,{...productRecord,variants});
        await persistProductSchedule(form,productRecord);
        s.editor=null;s.editorRevision=null;
        s.notice='Product type, prices, drink sizes, modifier assignments and time availability were saved and verified in the catalog draft.';
        await refresh();return;
      }
      if(type==='deal'){
        const existing=s.dealDraft&&s.dealDraft.id?s.dealDraft:null;
        const submittedDealId=String(fd.get('deal_id')||''),formDealId=String(form.dataset.dealId||'');
        if(submittedDealId!==formDealId||submittedDealId!==(existing?existing.id:''))throw Error('The deal identity in this form no longer matches the selected deal. Reopen the intended deal; no changes were made.');
        s.components=readComponentGroups(form,{validate:!existing});
        const scheduleDraft=readDealSchedule(form,existing||{});
        s.dealDraft={
          ...(existing?existing:{}),title:fd.get('title'),description_en:fd.get('description_en'),
          base_price:fd.get('base_price'),sort_order:Number(fd.get('sort_order')||0),
          is_active:existing?fd.has('deal_active'):true,is_available:existing?fd.has('deal_available'):true
        };
        if(existing)await editDeal(s.dealDraft,submittedDealId,scheduleDraft);
        else await createDeal(s.dealDraft,scheduleDraft);
      }
    }
    function bind(){
      el.onclick=async event=>{
        const mediaButton=event.target.closest('[data-media-action]');
        if(mediaButton){
          if(mediaButton.disabled||s.saving||s.mediaBusy||s.error)return;
          try{await changeMediaReference(mediaButton.dataset.kind,mediaButton.dataset.id,mediaButton.dataset.mediaAction);}
          catch(error){s.mediaError=error&&error.message||'Image change failed.';render();}
          return;
        }
        const b=event.target.closest('[data-action]');if(!b)return;const a=b.dataset.action;
        if(a==='section-switch'){
          const section=normalizePrimaryCatalogSection(b.dataset.section);
          if(!section||section===s.page)return;
          if(s.editor){s.notice='Save or close the current editor before switching Menu sections. Unsaved changes have been preserved.';render();return;}
          if(s.saving||s.mediaBusy||s.editorLoadingDealId)return;
          s.page=section;s.notice=null;s.error=null;s.search='';
          try{await refresh();}catch(error){s.error=error&&error.message||'The Menu section could not be loaded.';render();}
          return;
        }
        if(a==='editor-cancel'){s.editor=null;s.editorRevision=null;s.notice=null;render();return;}
        if(a==='detail-close'){s.detail=null;render();return;}
        if(b.disabled||s.saving||s.mediaBusy||s.editorLoadingDealId)return;
        if(s.editor&&['product-branches','modifier-group-add','modifier-group-edit','modifier-group-product','category-add','category-edit','subcategory-add','subcategory-edit','product-add','product-edit','deal-add','deal-edit'].includes(a)){s.notice='Save or close the current editor before opening another item. Unsaved changes have been preserved.';render();return;}
        try{
          if(s.error&&a!=='refresh'&&a!=='media-recover')throw Error('Catalog data is not verified. Refresh successfully before making any changes.');
          if(a==='refresh'){if(s.editor)throw Error('Save or close the open editor before refreshing; unsaved changes have been preserved.');await refresh();}
          else if(a==='media-recover')await recoverPendingMedia(b.dataset.path||null);
          else if(a==='load-more'){if(s.editor)throw Error('Save or close the open editor before loading another page; unsaved changes have been preserved.');await loadMore(b.dataset.kind,b.dataset.collectionId||null);}
          
          else if(a==='product-branches')await openProductBranchAvailability(b.dataset.id);
          else if(a==='modifier-group-add'){s.editor={type:'modifierGroup',group:null,modifiers:[{name_en:'',name_ur:'',price_mode:'FREE',fixed_price:null,is_active:true}]};s.editorRevision=s.revision;s.error=null;s.notice=null;render();}
          else if(a==='modifier-group-edit'){const group=s.modifierGroups.find(item=>item.id===b.dataset.id);if(!group)throw Error('Modifier group could not be found.');s.editor={type:'modifierGroup',group:JSON.parse(JSON.stringify(group)),modifiers:JSON.parse(JSON.stringify(group.modifiers||[]))};s.editorRevision=s.revision;s.error=null;s.notice=null;render();}
          else if(a==='modifier-group-product')await openModifierAssignment(b.dataset.id);
          else if(a==='modifier-option-add'){const form=el.querySelector('form[data-form="modifierGroup"]');if(!form)throw Error('Open a modifier group before adding an option.');s.editor.modifiers=readModifierOptionRows(form);s.editor.modifiers.push({name_en:'',name_ur:'',price_mode:'FREE',fixed_price:null,is_active:true});render();}
          else if(a==='modifier-option-remove'){const form=el.querySelector('form[data-form="modifierGroup"]');if(!form)throw Error('Open a modifier group before changing its options.');s.editor.modifiers=readModifierOptionRows(form);const row=b.closest('[data-modifier-option-row]'),index=Array.from(form.querySelectorAll('[data-modifier-option-row]')).indexOf(row);if(index<0)throw Error('Modifier option row could not be found.');if(s.editor.modifiers[index].id)s.editor.modifiers[index].is_active=false;else s.editor.modifiers.splice(index,1);render();}
          else if(a==='category-add'){s.editor={type:'category'};s.editorRevision=s.revision;render();}
          else if(a==='category-edit'){const category=s.categories.find(c=>c.id===b.dataset.id);if(!category)throw Error('Category could not be found.');s.editor={type:'category',category};s.editorRevision=s.revision;render();}
          else if(a==='subcategory-add'){if(!s.categories.some(c=>c.category_kind==='menu'&&c.is_active!==false))throw Error('Create an active menu category before adding a subcategory.');s.editor={type:'subcategory'};s.editorRevision=s.revision;render();}
           else if(a==='subcategory-edit'){const subcategory=s.subcategories.find(x=>x.id===b.dataset.id);if(!subcategory)throw Error('Subcategory could not be found.');s.editor={type:'subcategory',subcategory};s.editorRevision=s.revision;render();}
           else if(a==='deal-kind-select'){
             const form=el.querySelector('form[data-form="deal"]');
             if(!form||!['FIXED_BUNDLE','TIME_LIMITED_BUNDLE'].includes(b.dataset.kind))throw Error('Choose a supported deal format.');
             const enabled=b.dataset.kind==='TIME_LIMITED_BUNDLE';
             const checkbox=form.querySelector('[name="schedule_enabled"]'),content=form.querySelector('[data-schedule-content]');
             if(!checkbox)throw Error('The deal availability control could not be found.');
             checkbox.checked=enabled;if(content)content.hidden=!enabled;
             s.dealDraft={...(s.dealDraft||{}),deal_type:b.dataset.kind};
             form.querySelectorAll('[data-action="deal-kind-select"]').forEach(card=>{
               const selected=card.dataset.kind===b.dataset.kind;
               card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',selected?'true':'false');
             });
           }
           else if(a==='product-kind-select'){
             const form=el.querySelector('form[data-form="product"]');
             if(!form||!PRODUCT_KINDS.some(item=>item.key===b.dataset.kind))throw Error('Choose a valid product type.');
             const fd=new FormData(form),currentSchedule=s.editor&&s.editor.productSchedule||{enabled:false};
             s.editor.product={
               id:fd.get('id')||undefined,product_kind:b.dataset.kind,category_id:fd.get('category_id'),
               subcategory_id:fd.get('subcategory_id'),name_en:fd.get('name_en'),name_ur:fd.get('name_ur'),
               description_en:fd.get('description_en'),description_ur:fd.get('description_ur'),
               sort_order:Number(fd.get('sort_order')||0),featured:fd.has('featured'),
               is_active:fd.has('is_active'),is_available:fd.has('is_available'),
               variants:readVariantRows(form),modifier_group_ids:readProductModifierGroupIds(form)
             };
             const scheduleDraft=readProductScheduleDraft(form,currentSchedule,false);
             s.editor.productSchedule=scheduleDraft.enabled
               ?{...currentSchedule,enabled:true,weekly_windows:scheduleDraft.weekly_windows,one_off_windows:scheduleDraft.one_off_windows}
               :{...currentSchedule,enabled:false};
             render();
           }
           else if(a==='product-add')await openProduct(null);
          else if(a==='product-edit')await openProduct(s.products.find(p=>p.id===b.dataset.id));
          else if(a==='deal-add')openDeal();
          else if(a==='variant-add'){
             const form=el.querySelector('form[data-form="product"]');
             if(!form)throw Error('Open a product before adding a customer choice.');
             const current=readVariantRows(form),used=new Set(current.map(row=>row.size_key));
             let next=1;while(used.has('OPTION_'+next))next++;
             if(!s.editor.product)s.editor.product={};
             s.editor.product.variants=[...current,{size_key:'OPTION_'+next,size_label:'Option '+(current.length+1),price:'',variant_kind:'standard',pack_quantity:null,pack_unit:null,is_standalone_sellable:true,is_active:true,is_available:true}];
             render();
           }
           else if(a==='variant-toggle'){
             const form=el.querySelector('form[data-form="product"]'),current=readVariantRows(form),row=b.closest('[data-variant-row]');
             const index=Array.from(form.querySelectorAll('[data-variant-row]')).indexOf(row);
             if(index<0)throw Error('The selected option could not be found.');
             const activeCount=current.filter(item=>item.is_active!==false).length;
             if(current[index].is_active!==false&&activeCount<=1)throw Error('A product must retain at least one active sale option. Archive the whole product when you need to stop selling every option.');
             current[index]={...current[index],is_active:current[index].is_active===false};
             s.editor.product=s.editor.product||{};s.editor.product.variants=current;render();
           }
           else if(a==='schedule-window-add'){
             const target=el.querySelector('[data-schedule-windows]');if(!target)throw Error('Open a product or deal before adding a weekly period.');
             target.insertAdjacentHTML('beforeend',scheduleWeeklyRow({days:[],local_start:'',local_end:'',is_all_day:false,effective_from:'',effective_to:''}));
           }
           else if(a==='schedule-oneoff-add'){
             const target=el.querySelector('[data-schedule-oneoffs]');if(!target)throw Error('Open a product or deal before adding a one-time period.');
             target.insertAdjacentHTML('beforeend',scheduleOneOffRow({}));
           }
           else if(a==='schedule-window-remove'){b.closest('[data-schedule-window]')?.remove();}
           else if(a==='schedule-oneoff-remove'){b.closest('[data-schedule-oneoff]')?.remove();}
          else if(a==='component-add'){
             const form=el.querySelector('form[data-form="deal"]');if(form)s.components=readComponentGroups(form,{validate:false});
             s.components.push({display_name:'',quantity:1,allow_repeat_option:false,max_units_per_option:null,options:[{}]});render();
           }
           else if(a==='component-choice-add'){
             const form=el.querySelector('form[data-form="deal"]');if(form)s.components=readComponentGroups(form,{validate:false});
             const index=Number(b.closest('[data-component-group]')?.dataset.groupIndex),group=s.components[index];
             if(!group||!/burger/i.test(group.display_name))throw Error('Multiple customer choices are supported only for a Burger component group.');
             if(group.options.length>=40)throw Error('A Burger group can contain at most 40 allowed choices.');
             if(group.options.length===1){
               const current=group.options[0],product=s.products.find(item=>item&&item.id===current.product_id);
               const variant=product&&product.variants.find(item=>item&&item.id===current.product_variant_id);
               const category=s.categories.find(item=>item&&item.is_active===true&&item.category_kind==='menu'&&
                 String(item.name_en||'').trim().toLowerCase()==='chicken burgers');
               const isSelectableBurger=!!(category&&product&&product.category_id===category.id&&variant&&
                 variant.is_active===true&&variant.is_standalone_sellable===true);
               if(!isSelectableBurger)group.options=[{},{}];
               else group.options.push({});
             }else group.options.push({});
             render();
           }
           else if(a==='component-choice-remove'){
             const form=el.querySelector('form[data-form="deal"]');if(form)s.components=readComponentGroups(form,{validate:false});
             const groupElement=b.closest('[data-component-group]'),choice=b.closest('[data-choice-row]');
             const index=Number(groupElement?.dataset.groupIndex),choiceIndex=Number(choice?.dataset.choiceIndex),group=s.components[index];
             if(!group||!/burger/i.test(group.display_name))throw Error('Only Burger choices can be removed individually.');
             if(group.options.length<=1)throw Error('Keep at least one Burger option in the group.');
             if(!Number.isSafeInteger(choiceIndex)||choiceIndex<0||choiceIndex>=group.options.length)throw Error('The selected Burger choice could not be identified.');
             group.options.splice(choiceIndex,1);render();
           }
           else if(a==='component-remove'){
             const form=el.querySelector('form[data-form="deal"]');if(form)s.components=readComponentGroups(form,{validate:false});
             const index=Number(b.closest('[data-component-group]')?.dataset.groupIndex);s.components.splice(index,1);render();
           }
           else if(a==='editor-cancel'){s.editor=null;render();}
          else if(a==='deal-detail'){s.detail=await read(READ.dealDetail,{deal_id:b.dataset.id});render();}
          else if(a==='deal-edit'){await openDealEdit(b.dataset.id,b.dataset.title);}
          else if(a==='detail-close'){s.detail=null;render();}
        }catch(e){s.error=e.message||'Catalog action failed.';render();}
      };
      el.onchange=event=>{
        if(event.target.matches('[data-branch-include]')){
          const row=event.target.closest('[data-branch-row]'),disabled=!event.target.checked||row.dataset.branchActive!=='true';
          row.querySelectorAll('select[data-field]').forEach(control=>{control.disabled=disabled;});
          if(s.error){s.error=null;s.notice=null;el.querySelector('[data-editor-error]')?.remove();el.querySelector('[data-editor-notice]')?.remove();}
          return;
        }
        if(event.target.closest('form[data-form]')&&s.error){
          s.error=null;s.notice=null;
          el.querySelector('[data-editor-error]')?.remove();
          el.querySelector('[data-editor-notice]')?.remove();
        }
        if(event.target.matches('[data-modifier-product-select]')){if(s.editor){event.target.value=s.modifierProduct?s.modifierProduct.id:'';s.notice='Save or close the open modifier editor before changing products.';render();return;}const id=event.target.value;if(id)loadModifierAssignments(id).catch(error=>{s.error=error.message||'Unable to load product modifiers.';render();});else{s.modifierProduct=null;s.modifierAssignments=[];s.modifierContextRevision=null;render();}return;}
        const mediaInput=event.target.closest('[data-media-upload]');
        if(mediaInput){const file=mediaInput.files&&mediaInput.files[0],kind=mediaInput.dataset.kind,id=mediaInput.dataset.id;mediaInput.value='';if(file)uploadMedia(kind,id,file).catch(()=>{});return;}
        if(event.target.matches('[data-field="selection_mode"]')||event.target.name==='selection_mode'){
          const form=event.target.closest('form[data-form="modifierGroup"]'),mode=event.target.value,multiple=mode.startsWith('MULTIPLE_');
          const min=form.querySelector('[name="min_select"]'),max=form.querySelector('[name="max_select"]');
          min.disabled=!multiple;max.disabled=!multiple;
          if(mode==='ONE_OPTIONAL'){min.value=0;max.value=1;}
          else if(mode==='ONE_REQUIRED'){min.value=1;max.value=1;}
          else if(mode==='MULTIPLE_OPTIONAL'){min.value=0;if(Number(max.value)<1)max.value=1;}
          else if(mode==='MULTIPLE_REQUIRED'){min.value=Math.max(1,Number(min.value)||1);if(Number(max.value)<Number(min.value))max.value=min.value;}
        }
        if(event.target.matches('[data-field="option_price_mode"]')){
          const row=event.target.closest('[data-modifier-option-row]'),price=row.querySelector('[data-field="option_fixed_price"]');
          price.disabled=event.target.value!=='FIXED';
          if(event.target.value!=='FIXED')price.value='';
        }
        if(event.target.matches('[data-choice-product]')){
          const row=event.target.closest('[data-choice-row]'),component=row.closest('[data-component-group]');
          const burgerChoices=component&&/burger/i.test(component.querySelector('[data-field="display_name"]').value)&&
            component.querySelectorAll('[data-choice-row]').length>1;
          const p=s.products.find(x=>x.id===event.target.value),select=row.querySelector('[data-choice-variant]');
          const variants=p?p.variants.filter(v=>v.is_active===true&&(!burgerChoices||v.is_standalone_sellable===true)): [];
          select.innerHTML=(p?'<option value="" selected disabled>Choose a variant</option>':'<option value="" selected disabled>Choose a product first</option>')+
            variants.map(v=>'<option value="'+esc(v.id)+'">'+esc(v.size_label)+(v.is_standalone_sellable===false?' · Deal-only':'')+'</option>').join('');
          select.required=true;
          if(variants.length)select.value=variants[0].id;
        }
        if(event.target.matches('[data-field="allow_repeat_option"]')){
          const group=event.target.closest('[data-component-group]'),input=group.querySelector('[data-field="max_units_per_option"]');
          input.disabled=!event.target.checked;
          if(event.target.checked){
            const quantity=group.querySelector('[data-field="quantity"]').value||1;
            if(/burger/i.test(group.querySelector('[data-field="display_name"]').value))input.value=quantity;
            else if(!input.value)input.value=quantity;
          }
        }
        if(event.target.matches('[data-field="quantity"]')){
          const group=event.target.closest('[data-component-group]'),input=group.querySelector('[data-field="max_units_per_option"]');
          input.max=event.target.value;
          if(group.querySelector('[data-field="allow_repeat_option"]').checked&&/burger/i.test(group.querySelector('[data-field="display_name"]').value))input.value=event.target.value;
          else if(Number(input.value)>Number(event.target.value))input.value=event.target.value;
        }
        if(event.target.matches('[data-field="category_id"]')){const selected=event.target.value,sub=el.querySelector('[data-field="subcategory_id"]');if(sub){const old=sub.value;sub.innerHTML='<option value="">No subcategory</option>'+s.subcategories.filter(x=>x.is_active!==false&&x.category_id===selected).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name_en)+'</option>').join('');if(Array.from(sub.options).some(o=>o.value===old))sub.value=old;}}
        if(event.target.matches('[data-field="variant_kind"]')){const row=event.target.closest('[data-variant-row]'),pack=event.target.value==='pack';row.querySelector('[data-field="pack_quantity"]').disabled=!pack;row.querySelector('[data-field="pack_unit"]').disabled=!pack;}
        if(event.target.matches('[name="schedule_enabled"]')){
          const content=el.querySelector('[data-schedule-content]');if(content)content.hidden=!event.target.checked;
          const kind=event.target.checked?'TIME_LIMITED_BUNDLE':'FIXED_BUNDLE';
          if(s.dealDraft)s.dealDraft.deal_type=kind;
          el.querySelectorAll('[data-action="deal-kind-select"]').forEach(card=>{const selected=card.dataset.kind===kind;card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',selected?'true':'false');});
        }
        if(event.target.matches('[name="product_schedule_enabled"]')){const content=el.querySelector('[data-product-schedule-content]');if(content)content.hidden=!event.target.checked;}
        if(event.target.matches('[data-field="is_all_day"]')){const row=event.target.closest('[data-schedule-window]');row.querySelector('[data-field="local_start"]').disabled=event.target.checked;row.querySelector('[data-field="local_end"]').disabled=event.target.checked;}
      };
      el.oninput=event=>{
        if(event.target.matches('[data-field="display_name"]')){
          const group=event.target.closest('[data-component-group]');
          if(group){
            const burger=/burger/i.test(event.target.value),actions=group.querySelector('.fcv3-choice-actions');
            const repeatLabel=group.querySelector('[data-repeat-option]');
            if(repeatLabel)repeatLabel.hidden=!burger;
            if(burger&&!actions){
              const wrapper=document.createElement('div');wrapper.className='fcv3-choice-actions';
              const add=document.createElement('button');add.type='button';add.className='fcv3-button';
              add.dataset.action='component-choice-add';add.textContent='+ Add burger choice';
              const help=document.createElement('small');help.textContent='Customers can choose each required burger from the configured list. Choices are included at no extra charge.';
              wrapper.append(add,help);
              const remove=group.querySelector('[data-action="component-remove"]');
              group.insertBefore(wrapper,remove||null);
            }else if(!burger&&actions)actions.remove();
          }
        }
        if(event.target.closest('form[data-form]')&&s.error){
          s.error=null;s.notice=null;
          el.querySelector('[data-editor-error]')?.remove();
          el.querySelector('[data-editor-notice]')?.remove();
        }
        if(event.target.matches('[data-primary-search]')){
          if(s.editor){s.notice='Close or save the current editor before changing the product search. Unsaved changes have been preserved.';render();return;}
          const value=event.target.value,position=event.target.selectionStart;s.search=value;render();
          const search=el.querySelector('[data-primary-search]');if(search){search.focus();if(Number.isInteger(position))search.setSelectionRange(position,position);}
        }
      };
      el.onsubmit=async event=>{
        const form=event.target.closest('form[data-form]');if(!form)return;event.preventDefault();if(s.saving||s.mediaBusy)return;
        if(s.error){s.notice='Correct the catalog issue before saving again, or close the editor.';return;}
        if(hasUnsafePendingMedia()){
          const message='A previous image metadata update may already have reached the catalog. Reconcile that exact image operation before saving; interrupted Storage-only uploads for other items do not block this editor.';
          s.mediaError=message;
          const modal=el.querySelector('.fcv3-editor-modal');
          if(modal){let alert=modal.querySelector('[data-media-error]');if(!alert){alert=document.createElement('div');alert.className='fcv3-error';alert.dataset.mediaError='';alert.setAttribute('role','alert');alert.setAttribute('aria-live','assertive');const currentForm=modal.querySelector('form[data-form]');modal.insertBefore(alert,currentForm||null);}alert.textContent=message;}
          return;
        }
        s.saving=true;s.error=null;s.mediaError=null;s.notice=null;
        const mutationCountBefore=s.mutationCount;
        const submitButton=event.submitter&&event.submitter.matches('button[type="submit"]')?event.submitter:null;
        const originalLabel=submitButton?submitButton.textContent:'';
        if(submitButton){submitButton.disabled=true;submitButton.textContent='Saving…';}
        try{
          await submit(form);
          if(s.mutationCount>mutationCountBefore){
            if(submitButton&&submitButton.isConnected)submitButton.textContent='Publishing…';
            const publication=await publishLatestRevision();
            s.notice='Saved and published to the customer Website (publication #'+publication.publication_number+').';
            render();
          }
        }
        catch(e){
          s.error=e&&e.message||'Catalog save failed.';
          const modal=el.querySelector('.fcv3-editor-modal');
          if(modal){
            let alert=modal.querySelector('[data-editor-error]');
            if(!alert){alert=document.createElement('div');alert.className='fcv3-error';alert.dataset.editorError='';alert.setAttribute('role','alert');alert.setAttribute('aria-live','assertive');const currentForm=modal.querySelector('form[data-form]');modal.insertBefore(alert,currentForm||null);}
            alert.textContent=s.error;
          }else render();
        }
        finally{
          s.saving=false;
          if(submitButton&&submitButton.isConnected){submitButton.disabled=false;submitButton.textContent=originalLabel;}
        }
      };
      el.onkeydown=event=>{
        if(event.key==='Escape'&&s.editor){event.preventDefault();s.editor=null;s.editorRevision=null;s.notice=null;render();}
      };
    }
    return {canSwitch:(page)=>!s.editor||normalizePrimaryCatalogSection(page)===s.page,mount:async(element,requestFn,mediaOptions={},page='products')=>{
      if(!element||typeof requestFn!=='function')throw Error('Primary catalog editor requires a root and authenticated request handler.');
      const section=normalizePrimaryCatalogSection(page);if(!section)throw Error('Choose a valid primary catalog section.');
      el=element;s.page=section;request=requestFn;
      mediaClient=mediaOptions&&mediaOptions.client||null;mediaRecoveryStore=mediaOptions&&mediaOptions.recoveryStore||null;
      mediaUserId=mediaOptions&&mediaOptions.userId||null;getPendingMutation=mediaOptions&&mediaOptions.getPendingMutation||null;
      createRequestId=mediaOptions&&mediaOptions.createRequestId||null;
      bind();await refresh();await inspectPendingMedia(mediaOptions&&mediaOptions.reconciliation||null);
      await publishApprovedInitialBaseline();
    },showPage:(element,page)=>{const section=normalizePrimaryCatalogSection(page);if(!element||!section)throw Error('Choose a valid primary catalog section.');if(section===s.page)return false;if(s.editor)throw Error('Save or close the current catalog editor before switching sections; unsaved changes have been preserved.');el=element;s.page=section;bind();render();return true;},refresh,getState:()=>JSON.parse(JSON.stringify(s))};
  }
  return {READ,WRITE,INITIAL_APPROVED_BASELINE,decideInitialBaselinePublication,normalizePrimaryCatalogSection,normalizeProductDraft,isVariantLinkedToProduct,normalizeBranchAvailabilityDraft,verifyBranchAvailabilityReadback,normalizeModifierGroupDraft,verifyModifierGroupReadback,buildModifierAssignmentPayload,verifyModifierAssignmentReadback,buildFixedComponentGroups,buildIncludedMappings,buildFixedDealEditDraft,groupDealScheduleWindows,normalizeDealScheduleDraft,sameDealSchedule,verifyScheduleReadback,sameFixedDealComponents,assertDealIdentity,eligibleChoiceProducts,verifyFixedDealDetail,createWorkspace};
});
