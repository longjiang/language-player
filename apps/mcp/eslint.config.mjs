import parser from '@typescript-eslint/parser';
import js from '@eslint/js';
export default [{files:['**/*.ts','**/*.mjs'],languageOptions:{parser},rules:{...js.configs.recommended.rules,'no-undef':'off','no-unused-vars':'off'}}];
