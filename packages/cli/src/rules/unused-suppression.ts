/**
 * Whether an ast-grep result is its own hint about an `ast-grep-ignore`
 * comment that suppresses nothing, rather than a match of any rule.
 *
 * Told apart by the message as well as the id, because
 * `unused-suppression` is also a name a user's rule may have: ast-grep reports
 * that rule's matches and its own hints under the one id. If ast-grep rewords
 * the hint, the vendor contract test fails.
 */
export function isUnusedSuppressionHint(result: {
  ruleId: string;
  message?: string;
}): boolean {
  return (
    result.ruleId === "unused-suppression" &&
    result.message === "Unused 'ast-grep-ignore' directive."
  );
}
