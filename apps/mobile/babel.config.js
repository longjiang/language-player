module.exports = function (api) {
  api.cache(true);
  const glyphTextPlugin = ({ types: t }) => ({
    visitor: {
      Program(path, state) {
        // Only transform app source. React Native's own dependency files also
        // contain <Text> elements; injecting an app alias into node_modules
        // makes Metro try to resolve that alias from the dependency directory.
        if (!state.filename || /[\\/]node_modules[\\/]/.test(state.filename)) return;
        // GlyphText itself deliberately renders NativeText directly.
        if (/[\\/]components[\\/]GlyphText\.[jt]sx$/.test(state.filename)) return;

        let hasTextElement = false;
        path.traverse({
          JSXOpeningElement(elementPath) {
            if (elementPath.node.name.type === 'JSXIdentifier' && elementPath.node.name.name === 'Text') {
              hasTextElement = true;
            }
          },
        });
        if (!hasTextElement) return;

        path.traverse({
          JSXIdentifier(identifierPath) {
            const parent = identifierPath.parentPath.node;
            if (
              identifierPath.node.name === 'Text' &&
              (t.isJSXOpeningElement(parent) || t.isJSXClosingElement(parent)) &&
              t.isJSXIdentifier(parent.name)
            ) {
              identifierPath.node.name = 'GlyphText';
            }
          },
        });

        path.unshiftContainer(
          'body',
          t.importDeclaration(
            [t.importSpecifier(t.identifier('GlyphText'), t.identifier('GlyphText'))],
            t.stringLiteral('@/components/GlyphText'),
          ),
        );
      },
    },
  });

  // Hermes cannot compile `import()` to bytecode ("Invalid expression
  // encountered"), and Babel leaves a dependency's dynamic imports alone
  // because Metro tells it the runtime supports them. kuromoji-ko's dist has
  // two — `await import("fs/promises")` and `await import("path")` — inside a
  // Node-only branch (`typeof process.versions.node !== "undefined"`), which is
  // dead on device and whose try/catch falls back to fetch() anyway. Without
  // this rewrite the Release archive fails in "Bundle React Native code and
  // images"; Debug builds never notice because they are not bytecode-compiled.
  // Scoped to node_modules so app code keeps its lazy `import()` semantics.
  const rejectDynamicImportInNodeModules = ({ types: t }) => ({
    visitor: {
      CallExpression(path, state) {
        if (!state.filename || !/[\\/]node_modules[\\/]/.test(state.filename)) return;
        if (path.node.callee.type !== 'Import') return;
        path.replaceWith(
          t.callExpression(
            t.memberExpression(t.identifier('Promise'), t.identifier('reject')),
            [
              t.newExpression(t.identifier('Error'), [
                t.stringLiteral(
                  'import() is not available in the React Native bundle',
                ),
              ]),
            ],
          ),
        );
      },
    },
  });

  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [glyphTextPlugin, rejectDynamicImportInNodeModules],
  };
};
