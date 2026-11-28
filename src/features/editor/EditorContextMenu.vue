<script setup lang="ts">
import { CopyDocument, DocumentCopy, Paperclip, Scissor, Select } from '@element-plus/icons-vue'
import { ElDropdownItem } from 'element-plus'
import ContextMenu from '@/components/ContextMenu.vue'
import { t } from '@/i18n'

defineProps<{ x: number; y: number; hasSelection: boolean; canChooseAttachments: boolean }>()
const emit = defineEmits<{
  close: [restoreFocus?: boolean]
  cut: []
  copy: []
  paste: []
  selectAll: []
  chooseAttachments: []
}>()
</script>

<template>
  <ContextMenu :x="x" :y="y" :label="t('编辑正文')" @close="emit('close', $event)">
    <ElDropdownItem :disabled="!hasSelection" :icon="Scissor" @click="emit('cut')">{{ t('剪切') }}</ElDropdownItem>
    <ElDropdownItem :disabled="!hasSelection" :icon="CopyDocument" @click="emit('copy')">
      {{ t('复制') }}
    </ElDropdownItem>
    <ElDropdownItem :icon="DocumentCopy" @click="emit('paste')">{{ t('粘贴') }}</ElDropdownItem>
    <ElDropdownItem :icon="Select" @click="emit('selectAll')">{{ t('全选') }}</ElDropdownItem>
    <ElDropdownItem v-if="canChooseAttachments" :icon="Paperclip" divided @click="emit('chooseAttachments')">
      {{ t('选择附件') }}
    </ElDropdownItem>
  </ContextMenu>
</template>
