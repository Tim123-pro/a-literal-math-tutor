  // ---------- structured output schemas for JSON-in-tag replies (Job 25) ----------
  // Passed via `opts.schema` to `sample(prompt, opts)`:
  //   - Ignored/stripped by `src/platform/claude.js` (zero change to Claude build).
  //   - Sent as `responseMimeType: "application/json"` + `responseSchema` by `src/platform/gemini-api.js`,
  //     which wraps the returned valid JSON back into `<tag>...</tag>` transparently so callers stay unchanged.
  const SCHEMA_ENGINE_TASK = {
    type: "object",
    nullable: true,
    properties: {
      kind: { type: "string" },
      part: { type: "string" },
      vars: { type: "array", items: { type: "string" } },
      goal: { type: "string" },
      equations: { type: "array", items: { type: "string" } },
      given: { type: "array", items: { type: "string" } },
      sense: { type: "string" },
      want: { type: "string" },
      param: { type: "string" },
      claim: { type: "string" },
      plain: { type: "string" }
    }
  };

  const SCHEMA_PRACTICE_ITEM = {
    type: "object",
    properties: {
      type: { type: "string" },
      level: { type: "string" },
      q: { type: "string" },
      choices: { type: "array", items: { type: "string" } },
      answer: { type: "string" },
      why: { type: "string" },
      marks: { type: "number" },
      hints: { type: "array", items: { type: "string" } },
      solution: { type: "string" },
      guide: {
        type: "array",
        items: { type: "object", properties: { point: { type: "string" }, marks: { type: "number" } }, required: ["point", "marks"] }
      },
      engine: SCHEMA_ENGINE_TASK
    },
    required: ["q"]
  };

  const SCHEMAS = {
    // 1. Grading Works paper grade (`10-grading-works.js`: 2 call sites)
    gw_grade: {
      tag: "grade",
      schema: {
        type: "object",
        properties: {
          addressed_to_grader: { type: "array", items: { type: "string" } },
          questions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                q: { type: "string" },
                parts: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      part: { type: "string" },
                      awarded: { type: "number" },
                      max: { type: "number" },
                      basis: { type: "string" },
                      route: { type: "string" },
                      reaches_goal: { type: "boolean" },
                      corrected: { type: "string" },
                      items: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            point: { type: "string" },
                            awarded: { type: "number" },
                            max: { type: "number" },
                            where: { type: "string" },
                            comment: { type: "string" }
                          },
                          required: ["awarded", "max"]
                        }
                      },
                      mistakes: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            kind: { type: "string" },
                            where: { type: "string" },
                            what: { type: "string" }
                          },
                          required: ["what"]
                        }
                      }
                    },
                    required: ["part", "awarded"]
                  }
                }
              },
              required: ["q", "parts"]
            }
          },
          summary: { type: "string" }
        },
        required: ["questions"]
      }
    },

    // 2. Grade my work student grade (`12-grade-my-work.js`: 1 call site)
    student_grade: {
      tag: "grade",
      schema: {
        type: "object",
        properties: {
          parts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                part: { type: "string" },
                max: { type: "number" },
                score: { type: "number" },
                direction: { type: "string" },
                method: { type: "string" },
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      max: { type: "number" },
                      awarded: { type: "number" },
                      where: { type: "string" },
                      comment: { type: "string" }
                    },
                    required: ["awarded", "max"]
                  }
                }
              },
              required: ["part", "score"]
            }
          },
          errors: {
            type: "array",
            items: {
              type: "object",
              properties: {
                where: { type: "string" },
                severity: { type: "string" },
                what: { type: "string" },
                fix: { type: "string" }
              },
              required: ["what"]
            }
          },
          wordy: {
            type: "array",
            items: {
              type: "object",
              properties: {
                where: { type: "string" },
                original: { type: "string" },
                concise: { type: "string" }
              }
            }
          },
          summary: { type: "string" }
        },
        required: ["parts", "summary"]
      }
    },

    // 3. Practice / lesson mini-check / homework item grading (`11-practice.js`, `23-lessons.js`, `25-homework.js`: 3 call sites)
    result: {
      tag: "result",
      schema: {
        type: "object",
        properties: {
          score: { type: "number" },
          verdict: { type: "string", enum: ["correct", "partial", "wrong"] },
          final_answer: { type: "string" },
          feedback: { type: "string" },
          missing: { type: "array", items: { type: "string" } },
          wrong_line: { type: "string" },
          fix: { type: "string" },
          next_step: { type: "string" }
        },
        required: ["score", "verdict", "feedback"]
      }
    },

    // 4. Practice set generation (`11-practice.js`: 1 call site)
    practice: {
      tag: "practice",
      schema: {
        type: "object",
        properties: {
          levels: {
            type: "array",
            items: {
              type: "object",
              properties: {
                level: { type: "string" },
                items: { type: "array", items: SCHEMA_PRACTICE_ITEM }
              },
              required: ["level", "items"]
            }
          }
        },
        required: ["levels"]
      }
    },

    // 4b. Practice item repair (`11-practice.js`: 1 call site)
    practice_repair: {
      tag: "practice",
      schema: {
        type: "object",
        properties: {
          items: { type: "array", items: SCHEMA_PRACTICE_ITEM }
        },
        required: ["items"]
      }
    },

    // 5. Teacher grading rules list (`10-grading-works.js`: 2 call sites)
    rules: {
      tag: "rules",
      schema: {
        type: "array",
        items: { type: "string" }
      }
    },

    // 6. Double-grading adjudicator (`10-grading-works.js`: 1 call site)
    adjudicate: {
      tag: "adjudicate",
      schema: {
        type: "object",
        properties: {
          parts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                q: { type: "string" },
                part: { type: "string" },
                pick: { type: "string", enum: ["first", "second", "unsure"] },
                why: { type: "string" }
              },
              required: ["q", "part", "pick", "why"]
            }
          }
        },
        required: ["parts"]
      }
    },

    // 7. Mark scheme / rubric (`12-grade-my-work.js`: 1 call site)
    rubric: {
      tag: "rubric",
      schema: {
        type: "object",
        properties: {
          total: { type: "number" },
          parts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                part: { type: "string" },
                marks: { type: "number" },
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      marks: { type: "number" },
                      idea: { type: "string" }
                    },
                    required: ["id", "marks", "idea"]
                  }
                }
              },
              required: ["part", "marks", "items"]
            }
          }
        },
        required: ["total", "parts"]
      }
    },

    // 8. Step-by-step claim breakdown (`15-step-check.js`: called on every Normal/Deep/Grade/Lesson run when !wantFigure)
    steps: {
      tag: "steps",
      schema: {
        type: "array",
        items: {
          type: "object",
          properties: {
            part: { type: "string" },
            say: { type: "string" },
            check: { type: "string", enum: ["geo", "alg", "none"] },
            pred: { type: "string" },
            task: SCHEMA_ENGINE_TASK
          },
          required: ["say", "check"]
        }
      }
    },

    // 9. Personalized 7-section lesson (`23-lessons.js`: 1 call site)
    lesson: {
      tag: "lesson",
      schema: {
        type: "object",
        properties: {
          method: { type: "string" },
          prereqs: { type: "array", items: { type: "string" } },
          why: { type: "string" },
          statement: { type: "string" },
          statement_engine: SCHEMA_ENGINE_TASK,
          proof: { type: "string" },
          recognise: { type: "string" },
          examples: {
            type: "array",
            items: {
              type: "object",
              properties: {
                level: { type: "string" },
                q: { type: "string" },
                answer: { type: "string" },
                solution: { type: "string" },
                engine: SCHEMA_ENGINE_TASK
              },
              required: ["q", "answer", "solution"]
            }
          },
          mistakes: { type: "string" },
          mini_check: { type: "array", items: SCHEMA_PRACTICE_ITEM }
        },
        required: ["method", "why", "statement", "proof", "recognise", "examples", "mistakes", "mini_check"]
      }
    },

    // 10. Batched homework generation (`25-homework.js`: 1 call site)
    homework: {
      tag: "homework",
      schema: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                slot: { type: "number" },
                level: { type: "string" },
                marks: { type: "number" },
                q: { type: "string" },
                hints: { type: "array", items: { type: "string" } },
                answer: { type: "string" },
                solution: { type: "string" },
                engine: SCHEMA_ENGINE_TASK
              },
              required: ["q", "answer", "solution"]
            }
          }
        },
        required: ["items"]
      }
    },

    // Bonus lightweight JSON callers (`24-mistakes.js`, `26-homework-hints.js`)
    tags: {
      tag: "tags",
      schema: { type: "array", items: { type: "string" } }
    },
    fix: {
      tag: "fix",
      schema: {
        type: "object",
        properties: { slip: { type: "string" }, steps: { type: "array", items: { type: "string" } }, answer: { type: "string" }, tip: { type: "string" } },
        required: ["slip", "steps", "answer"]
      }
    },
    hints: {
      tag: "hints",
      schema: { type: "array", items: { type: "string" } }
    },
    explain: {
      tag: "explain",
      schema: {
        type: "object",
        properties: {
          good: { type: "boolean" },
          feedback: { type: "string" }
        },
        required: ["good", "feedback"]
      }
    }
  };
