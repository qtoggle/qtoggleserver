import {createRouter, createWebHistory} from 'vue-router'

import {uiBase} from '@/config'
import HomePage from '@/pages/HomePage.vue'

export const router = createRouter({
    history: createWebHistory(uiBase),
    routes: [
        {path: '/', name: 'home', component: HomePage}
    ]
})
