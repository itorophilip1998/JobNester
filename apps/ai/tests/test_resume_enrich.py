import unittest

from app.services.resume_enrich import enrich_resume, _apply_bold_terms, _normalize_doc


class ResumeEnrichTests(unittest.IsolatedAsyncioTestCase):
    def test_normalize_and_bold_terms(self):
        doc = _normalize_doc(
            {
                "title": "Alex",
                "sections": [
                    {
                        "id": "skills",
                        "heading": "SKILLS",
                        "lines": [[{"text": "TypeScript and React"}]],
                    }
                ],
            }
        )
        bolded = _apply_bold_terms(doc, ["TypeScript"])
        runs = bolded["sections"][0]["lines"][0]
        self.assertTrue(
            any(r.get("bold") and "TypeScript" in r.get("text", "") for r in runs)
        )

    async def test_enrich_fallback_without_llm(self):
        result = await enrich_resume(
            {
                "resume": {
                    "title": "Alex",
                    "sections": [
                        {
                            "id": "skills",
                            "heading": "SKILLS",
                            "lines": [[{"text": "Node and TypeScript"}]],
                        },
                        {
                            "id": "exp",
                            "heading": "EXPERIENCE",
                            "lines": [
                                [{"text": "Built APIs in TypeScript"}],
                                [{"text": "Owned product delivery"}],
                            ],
                        },
                    ],
                },
                "jdText": "Looking for TypeScript engineers with product ownership." * 2,
                "boldTerms": ["TypeScript"],
                "useAi": False,
            }
        )
        self.assertEqual(result["method"], "structure-preserved")
        self.assertEqual(result["sections"][0]["heading"], "SKILLS")
        self.assertGreaterEqual(len(result["sections"][1]["lines"]), 2)
