import 'dotenv/config';
import * as matcher from '../src/utils/opportunityMatcher.ts';
import * as web from '../server/webResearch.ts';
import * as db from '../server/database.ts';

async function trace() {
  const testMessage = 'إزاي أستفيد من التطبيق؟';
  console.log(`=== TRACING QUERY: "${testMessage}" ===\n`);

  // 1. زمن تقييم المطابقة الداخلية
  const t0 = Date.now();
  const snapshot = db.getPlatformSnapshot();
  const matchResult = matcher.evaluateNasihRecommendations({
    message: testMessage,
    history: [],
    listings: snapshot.listings,
    userLat: 30.0444,
    userLng: 31.2357,
    hasImage: false,
  });
  const matchDuration = Date.now() - t0;
  console.log(`1. evaluateNasihRecommendations Duration: ${matchDuration}ms`);
  console.log(`   - matchStatus: ${matchResult.matchStatus}`);
  console.log(`   - recommendedItems count: ${matchResult.recommendedListings?.length || 0}`);

  // 2. خطة البحث التخمينية
  const t1 = Date.now();
  const plan = web.buildHeuristicResearchPlan(testMessage, 'ar');
  const planDuration = Date.now() - t1;
  console.log(`\n2. buildHeuristicResearchPlan Duration: ${planDuration}ms`);
  console.log(`   - English Queries:`, plan.englishQueries);
  console.log(`   - Arabic Queries:`, plan.arabicQueries);
  console.log(`   - Wikipedia AR Query: "${plan.wikiQueryAr}"`);
  console.log(`   - Wikipedia EN Query: "${plan.wikiQueryEn}"`);

  // 3. زمن تنفيذ البحث الخارجي (Wikipedia + Web)
  const t2 = Date.now();
  const webRes = await web.runLiveExternalWebResearch(plan, { timeoutMs: 6000 });
  const webDuration = Date.now() - t2;
  console.log(`\n3. runLiveExternalWebResearch Duration: ${webDuration}ms`);
  console.log(`   - Queries Executed:`, webRes.queriesExecuted);
  console.log(`   - Documents Retrieved Count: ${webRes.documents.length}`);
  webRes.documents.forEach((d, idx) => {
    console.log(`     [Doc ${idx + 1}] Title: "${d.title}" | Snippet: "${d.snippet.slice(0, 120)}..."`);
  });
}

trace().catch(console.error);
