import stylistic from '@stylistic/eslint-plugin'
import {defineConfigWithVueTs, vueTsConfigs} from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'

export default defineConfigWithVueTs(
    {
        ignores: ['dist/**', 'auto-imports.d.ts', 'components.d.ts']
    },
    pluginVue.configs['flat/recommended'],
    vueTsConfigs.recommended,
    stylistic.configs.customize({
        indent: 4,
        quotes: 'single',
        semi: false,
        braceStyle: 'stroustrup',
        commaDangle: 'never'
    }),
    {
        rules: {
            '@stylistic/max-len': ['error', {code: 120, ignoreUrls: true}],
            '@stylistic/object-curly-spacing': ['error', 'never'],
            'vue/html-indent': ['error', 4],
            'vue/max-attributes-per-line': ['error', {singleline: 3}]
        }
    }
)
