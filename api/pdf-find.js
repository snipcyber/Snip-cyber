[stdout cut: the last 4000 of 19142 bytes]
ity.answer,
        components: liquidity.components
      };
      return res.status(200).json({
        answer: liquidity.answer,
        period: liquidity.period,
        components: liquidity.components,
        sourceQuote: liquidity.sourceQuote,
        evidence: [evidence],
        pageCount
      });
    }

    // Do not fall back to generative retrieval for liquidity-composition
    // questions. If the complete, reconciled disclosure was not extracted,
    // fail closed rather than risk returning components from another period.
    const isLiquidityCompositionQuestion =
      /\bliquidity\b/i.test(question) &&
      /\b(?:what made up|what resources|resources did|compris|component|break ?down|composition|consist of|include)\b/i.test(question);
    if (isLiquidityCompositionQuestion) {
      return res.status(200).json({ answer: null, evidence: [], pageCount });
    }

    const financial = selectPrimaryFinancialEvidence(question, financialRows);
    if (financial) {
      const { row } = financial;
      const evidence = {
        block_index: row.index,
        block_id: row.id,
        passage: row.text,
        text: row.text,
        quote: financial.sourceQuote,
        section: row.section,
        page: row.page,
        period: financial.period,
        context: row.periodContext,
        answer: financial.answer
      };
      return res.status(200).json({
        answer: financial.answer,
        period: financial.period,
        sourceQuote: financial.sourceQuote,
        evidence: [evidence],
        pageCount
      });
    }

    if (isExplicitPrimaryStatementCashQuestion(question)) {
      return res.status(200).json({
        answer: null,
        evidence: [],
        pageCount
      });
    }

    // Pass every extracted PDF block to hybrid retrieval. A lexical-only
    // shortlist can discard the exact disclosure when the question paraphrases
    // the report's wording. It also makes block_index refer to the original
    // document index while the verifier sees a compacted array, which can map
    // valid evidence to the wrong page. Let find.js rank the complete source.
    const payloadBlocks = blocks;
    const analysisResponse = captureResponse();
    const analysisPromise = findHandler({
      method: "POST",
      snipInternalVerified: true,
      body: { question, blocks: payloadBlocks },
      headers: {}
    }, analysisResponse);
    await withAbort(analysisPromise, controller.signal);
    const result = analysisResponse.body || {};
    if (analysisResponse.statusCode < 200 || analysisResponse.statusCode >= 300) {
      return res.status(502).json({ error: result.error || "Snip could not analyze this PDF." });
    }

    // Updated evidence mapping logic
    const evidence = (Array.isArray(result.evidence) ? result.evidence : []).map(item => {
      const payloadIdx = item.block_index != null ? Number(item.block_index) : -1;
      const block = (payloadIdx >= 0 && payloadIdx < payloadBlocks.length ? payloadBlocks[payloadIdx] : null)
        || blocks.find(b => b.id === item.block_id);

      if (!block) return null;
      return { 
        ...item, 
        block_id: block.id, 
        block_index: block.index, 
        page: block.page,
        ocr: block.ocr === true,
        text: String(item.text || item.passage || block.text || "").trim() 
      };
    }).filter(item => item?.text && Number.isInteger(item.page) && item.page >= 1);

    return res.status(200).json({ evidence: evidence.slice(0, 3), pageCount });
  } catch (error) {
    console.error("Snip PDF search error:", error);
    const status = controller.signal.aborted ? 504 : errorStatus(error);
    const message = controller.signal.aborted && status === 504
      ? "Searching this PDF took too long. Try a smaller file or a direct PDF link."
      : error?.message || "Could not search this PDF.";
    return res.status(status).json({ error: message });
  } finally {
    clearTimeout(timer);
    await dispatcher.close();
  }
}