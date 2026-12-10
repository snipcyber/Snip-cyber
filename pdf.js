[stdout cut: the last 4000 of 63545 bytes]
xecutive Brief…";
    let reservationId = null;
    try {
      const reservation = await send({ type: "SNIP_USAGE_RESERVE" });
      if (!reservation?.ok || !reservation.reservation_id)
        throw new Error(reservation?.error || "Sign in to reserve a Snip search.");
      reservationId = reservation.reservation_id;
      const result = await send({ type: "SNIP_BACKEND_PDF_SUMMARY", url: pdfUrl, reservationId });
      if (!result?.ok || !result.data?.brief)
        throw new Error(result?.error || "Could not create the Executive Brief.");
      const data = result.data;
      const consumed = await send({ type: "SNIP_USAGE_COMMIT", reservationId });
      if (!consumed?.ok || consumed.consumed === false) throw new Error(consumed?.error || "Could not confirm usage.");
      $("usage").textContent = usageText(consumed);
      output.textContent = data.brief;
      panel.hidden = false;
      $("status").textContent = `Executive Brief ready · ${data.pagesUsed || data.pageCount || 0} pages analyzed.`;
      button.textContent = "Refresh Executive Brief";
    } catch (error) {
      if (reservationId) await send({ type: "SNIP_USAGE_RELEASE", reservationId }).catch(() => {});
      $("status").textContent = error?.message || "Could not create the Executive Brief.";
    } finally {
      button.disabled = false;
    }
  }

  async function choosePaidPlan(plan) {
    if (paymentCheckInProgress) return;
    paymentCheckInProgress = true;
    const buttons = [$('pro'), $('unlimited')];
    buttons.forEach(button => { if (button) button.disabled = true; });
    $('status').textContent = 'Opening secure checkout…';
    try {
      const opened = await send({ type: 'SNIP_OPEN_PAYMENT', plan });
      if (!opened?.ok) throw new Error(opened?.error || 'Could not open checkout. Please try again.');
      $('status').textContent = 'Complete checkout in the ExtensionPay tab. Snip will update your plan automatically when payment is confirmed.';
      // Keep checking the provider's authoritative entitlement while this Snip
      // window remains open; no manual refresh is needed after checkout.
      const started = Date.now();
      while (Date.now() - started < 120000) {
        await delay(2000);
        const usage = await send({ type: 'SNIP_GET_USAGE' });
        if (usage?.ok && usage.plan === plan) {
          await refresh();
          $('upgrade').hidden = true;
          $('status').textContent = `Payment confirmed · ${usage.plan === 'unlimited' ? 'Unlimited' : 'Pro'} plan is active.`;
          return;
        }
      }
      $('status').textContent = 'Checkout opened. Your plan will update when ExtensionPay confirms payment; if you have already paid, wait a moment and reopen Snip to check again.';
    } catch (error) {
      $('status').textContent = error?.message || 'Could not open checkout. Please try again.';
    } finally {
      paymentCheckInProgress = false;
      buttons.forEach(button => { if (button) button.disabled = false; });
    }
  }
  $('pro').onclick=()=>choosePaidPlan('pro');
  $('unlimited').onclick=()=>choosePaidPlan('unlimited');
  $('manage').onclick=async()=>{
    $('status').textContent='Opening ExtensionPay subscription management…';
    const result=await send({type:'SNIP_MANAGE_PAYMENT'});
    if(!result?.ok) $('status').textContent=result?.error||'Could not open subscription management. Please try again.';
  };
  $('password')?.addEventListener('keydown',e=>{if(e.key==='Enter')submitAuth()});
  if(!pdfUrl){ $('status').textContent='No PDF was provided.'; }
  else {
    try{$('pdf-title').textContent=decodeURIComponent(new URL(pdfUrl).pathname.split('/').pop()||'PDF')}catch{$('pdf-title').textContent='PDF'}
    if($('pdf-viewer')) startViewerLoad(false).then(() => restoreSavedHighlight()).catch(() => {});
  }
  refresh();
  // Keep entitlement and the visible plan cards synchronized without reopening the PDF window.
  setInterval(() => { if (!paymentCheckInProgress) refresh(); }, 8000);
})();