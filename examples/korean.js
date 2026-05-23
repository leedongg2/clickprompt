/**
 * Wide-character (Hangul / CJK / emoji) smoke test.
 *
 * Before the v0.4.0 fixes, text() and autocomplete() cursors landed in
 * the wrong column when labels or input contained Korean. This example
 * exercises the wide-char code path.
 */

import { text, select, confirm, CancelledError } from "../dist/esm/index.js";

try {
  const name = await text({
    message: "프로젝트 이름",
    placeholder: "내-프로젝트",
    validate: (v) => v.length >= 2 || "최소 두 글자 이상",
  });

  const stack = await select({
    message: "기술 스택을 선택하세요",
    options: [
      { label: "Next.js + Supabase",   value: "next",    hint: "풀스택 추천" },
      { label: "Astro + Cloudflare",   value: "astro",   hint: "정적 사이트" },
      { label: "SvelteKit + Vercel",   value: "svelte" },
      { label: "Nuxt + Pinia",         value: "nuxt" },
      { label: "Remix + Prisma",       value: "remix" },
    ],
  });

  const ok = await confirm({
    message: `${name} 프로젝트를 생성할까요?`,
    yesLabel: "네",
    noLabel: "아니오",
  });

  if (ok) {
    console.log(`\n✅ ${name} (${stack}) 생성 시작!`);
  } else {
    console.log("\n취소했어요");
  }
} catch (err) {
  if (err instanceof CancelledError) {
    console.log("\n(중단됨)");
    process.exit(130);
  }
  throw err;
}
