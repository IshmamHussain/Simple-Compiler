#include "codegen.h"
#include <ctype.h>
#include <stdarg.h>

static void emit(AsmProgram *prog, const char *fmt, ...) {
  char buf[512];
  va_list args;
  va_start(args, fmt);
  vsnprintf(buf, sizeof(buf), fmt, args);
  va_end(args);

  AsmLine *l = (AsmLine *)calloc(1, sizeof(AsmLine));
  if (!l)
    exit(EXIT_FAILURE);
  l->text = mc_strdup(buf);
  if (!prog->head)
    prog->head = prog->tail = l;
  else {
    prog->tail->next = l;
    prog->tail = l;
  }
  prog->count++;
}

/* --- Literal pools (.data constants for strings and floats) --- */

typedef struct {
  char *label;
  char *value;
} DataConst;

typedef struct {
  DataConst items[256];
  int count;
} ConstPool;

static int is_int_lit(const char *s) {
  if (!s || !*s || strchr(s, '.'))
    return 0;
  int i = (s[0] == '-') ? 1 : 0;
  if (!isdigit((unsigned char)s[i]))
    return 0;
  for (; s[i]; i++)
    if (!isdigit((unsigned char)s[i]))
      return 0;
  return 1;
}

static int is_float_lit(const char *s) {
  if (!s || !*s || !strchr(s, '.'))
    return 0;
  int i = (s[0] == '-') ? 1 : 0;
  int digits = 0;
  for (; s[i]; i++) {
    if (isdigit((unsigned char)s[i]))
      digits = 1;
    else if (s[i] != '.' && s[i] != 'e' && s[i] != 'E' && s[i] != '+' &&
             s[i] != '-')
      return 0;
  }
  return digits;
}

static int is_str_lit(const char *s) { return s && s[0] == '"'; }

static int is_char_lit(const char *s) { return s && s[0] == '\''; }

static int is_bool_lit(const char *s) {
  return s && (strcmp(s, "true") == 0 || strcmp(s, "false") == 0);
}

static int parse_array_ref(const char *s, char *arr_out, size_t arr_sz,
                           char *idx_out, size_t idx_sz) {
  if (!s || is_str_lit(s) || is_char_lit(s))
    return 0;
  const char *lb = strchr(s, '[');
  const char *rb = lb ? strrchr(s, ']') : NULL;
  if (!lb || !rb || rb <= lb + 1)
    return 0;
  size_t alen = (size_t)(lb - s);
  size_t ilen = (size_t)(rb - lb - 1);
  if (alen == 0 || alen >= arr_sz || ilen >= idx_sz)
    return 0;
  memcpy(arr_out, s, alen);
  arr_out[alen] = '\0';
  memcpy(idx_out, lb + 1, ilen);
  idx_out[ilen] = '\0';
  return 1;
}

static const char *pool_add(ConstPool *pool, const char *prefix,
                            const char *val) {
  for (int i = 0; i < pool->count; i++) {
    if (strcmp(pool->items[i].value, val) == 0)
      return pool->items[i].label;
  }
  if (pool->count >= 256)
    return pool->items[0].label;
  char lbl[32];
  snprintf(lbl, sizeof(lbl), "%s_%d", prefix, pool->count);
  pool->items[pool->count].label = mc_strdup(lbl);
  pool->items[pool->count].value = mc_strdup(val);
  return pool->items[pool->count++].label;
}

static void pool_free(ConstPool *pool) {
  for (int i = 0; i < pool->count; i++) {
    free(pool->items[i].label);
    free(pool->items[i].value);
  }
  pool->count = 0;
}

static void format_nasm_string(const char *quoted, char *out, size_t sz) {
  /* Convert "\"hello\\n\"" into NASM db bytes: `"hello", 10, 0` */
  size_t pos = 0;
  int in_str = 0;
  size_t len = strlen(quoted);
  size_t start = (len > 0 && quoted[0] == '"') ? 1 : 0;
  size_t end = (len > 1 && quoted[len - 1] == '"') ? len - 1 : len;

  for (size_t i = start; i < end && pos + 16 < sz; i++) {
    unsigned char c = (unsigned char)quoted[i];
    int special = -1;
    if (c == '\n') {
      special = 10;
    } else if (c == '\t') {
      special = 9;
    } else if (c == '\r') {
      special = 13;
    } else if (c == '\\' && i + 1 < end) {
      char nxt = quoted[i + 1];
      if (nxt == 'n') {
        special = 10;
        i++;
      } else if (nxt == 't') {
        special = 9;
        i++;
      } else if (nxt == 'r') {
        special = 13;
        i++;
      } else if (nxt == '"') {
        special = 34;
        i++;
      } else if (nxt == '\\') {
        special = 92;
        i++;
      }
    } else if (c == '"') {
      special = 34;
    }

    if (special >= 0) {
      if (in_str) {
        pos += (size_t)snprintf(out + pos, sz - pos, "\", ");
        in_str = 0;
      }
      pos += (size_t)snprintf(out + pos, sz - pos, "%d, ", special);
    } else {
      if (!in_str) {
        out[pos++] = '"';
        in_str = 1;
      }
      out[pos++] = (char)c;
    }
  }
  if (in_str)
    pos += (size_t)snprintf(out + pos, sz - pos, "\", ");
  snprintf(out + pos, sz - pos, "0");
}

/* --- Per-function stack frame & variable slots --- */

typedef struct {
  char *name;
  DataType type;
  int is_array;
  int is_array_param;
  int array_size;
  int is_global;
  int rbp_offset; /* [rbp - rbp_offset] for locals/params/temps */
} VarSlot;

typedef struct {
  VarSlot slots[512];
  int count;
  int stack_bytes;
  DataType func_ret;
} Frame;

static VarSlot *frame_find(Frame *f, const char *name) {
  if (!name)
    return NULL;
  for (int i = 0; i < f->count; i++) {
    if (strcmp(f->slots[i].name, name) == 0)
      return &f->slots[i];
  }
  return NULL;
}

static VarSlot *frame_add_global(Frame *f, const char *name, DataType type,
                                 int is_array, int array_size) {
  VarSlot *ex = frame_find(f, name);
  if (ex)
    return ex;
  if (f->count >= 512)
    return &f->slots[0];
  VarSlot *s = &f->slots[f->count++];
  s->name = mc_strdup(name);
  s->type = type;
  s->is_array = is_array;
  s->array_size = array_size > 0 ? array_size : 1;
  s->is_global = 1;
  s->rbp_offset = 0;
  return s;
}

static VarSlot *frame_add_local(Frame *f, const char *name, DataType type,
                                int is_array, int array_size,
                                int is_array_param) {
  VarSlot *ex = frame_find(f, name);
  if (ex) {
    if (ex->type == TYPE_UNKNOWN && type != TYPE_UNKNOWN)
      ex->type = type;
    return ex;
  }
  if (f->count >= 512)
    return &f->slots[0];
  int elems = (is_array && !is_array_param && array_size > 0) ? array_size : 1;
  f->stack_bytes += elems * 8;
  VarSlot *s = &f->slots[f->count++];
  s->name = mc_strdup(name);
  s->type = type;
  s->is_array = is_array;
  s->is_array_param = is_array_param;
  s->array_size = elems;
  s->is_global = 0;
  s->rbp_offset = f->stack_bytes;
  return s;
}

static void frame_free(Frame *f) {
  for (int i = 0; i < f->count; i++)
    free(f->slots[i].name);
  f->count = 0;
  f->stack_bytes = 0;
}

static int scope_is_inside(const Scope *s, const Scope *anc) {
  for (const Scope *cur = s; cur; cur = cur->parent) {
    if (cur == anc)
      return 1;
  }
  return 0;
}

static const Scope *find_func_scope(const SymbolTable *symtab,
                                    const char *fn_name) {
  if (!symtab || !fn_name)
    return NULL;
  size_t len = strlen(fn_name);
  for (const Scope *s = symtab->all_scopes_head; s; s = s->next_all) {
    if (s->label && strncmp(s->label, fn_name, len) == 0 &&
        s->label[len] == '#') {
      return s;
    }
  }
  return NULL;
}

static DataType lookup_func_ret(const SymbolTable *symtab,
                                const char *fn_name) {
  if (!symtab || !fn_name)
    return TYPE_INT;
  for (const Scope *s = symtab->all_scopes_head; s; s = s->next_all) {
    for (const SymbolEntry *e = s->entries; e; e = e->next) {
      if (e->kind == SYM_FUNC && strcmp(e->name, fn_name) == 0)
        return e->type;
    }
  }
  return TYPE_INT;
}

static DataType operand_type(Frame *f, const char *op) {
  if (!op)
    return TYPE_INT;
  if (is_float_lit(op))
    return TYPE_FLOAT;
  if (is_str_lit(op))
    return TYPE_STRING;
  if (is_int_lit(op) || is_bool_lit(op) || is_char_lit(op))
    return TYPE_INT;
  char arr[128], idx[128];
  if (parse_array_ref(op, arr, sizeof(arr), idx, sizeof(idx))) {
    VarSlot *vs = frame_find(f, arr);
    return vs ? vs->type : TYPE_INT;
  }
  VarSlot *vs = frame_find(f, op);
  return vs ? vs->type : TYPE_INT;
}

static void add_operand_slot(Frame *f, const char *op) {
  if (!op || is_int_lit(op) || is_float_lit(op) || is_str_lit(op) ||
      is_char_lit(op) || is_bool_lit(op)) {
    return;
  }
  char arr[128], idx[128];
  if (parse_array_ref(op, arr, sizeof(arr), idx, sizeof(idx))) {
    if (!frame_find(f, arr))
      frame_add_local(f, arr, TYPE_INT, 1, 1, 0);
    add_operand_slot(f, idx);
    return;
  }
  if (!frame_find(f, op))
    frame_add_local(f, op, TYPE_UNKNOWN, 0, 1, 0);
}

static void build_frame(Frame *f, const SymbolTable *symtab,
                        const char *fn_name, const TACInstr *start_ins,
                        const TACInstr *end_ins) {
  memset(f, 0, sizeof(*f));
  f->func_ret = fn_name ? lookup_func_ret(symtab, fn_name) : TYPE_INT;

  /* 1. Register true globals (scope depth 0) */
  for (const Scope *s = symtab ? symtab->all_scopes_head : NULL; s;
       s = s->next_all) {
    if (s->depth != 0)
      continue;
    for (const SymbolEntry *e = s->entries; e; e = e->next) {
      if (e->kind == SYM_VAR || e->kind == SYM_ARRAY) {
        const char *vname = e->tac_name ? e->tac_name : e->name;
        frame_add_global(f, vname, e->type, e->kind == SYM_ARRAY,
                         e->array_size);
      }
    }
  }

  /* 2. Register function parameters and locals from symbol table */
  const Scope *fn_scope = fn_name ? find_func_scope(symtab, fn_name) : NULL;
  for (const Scope *s = symtab ? symtab->all_scopes_head : NULL; s;
       s = s->next_all) {
    if (fn_scope) {
      if (!scope_is_inside(s, fn_scope))
        continue;
    } else if (s->depth == 0) {
      continue;
    }
    for (const SymbolEntry *e = s->entries; e; e = e->next) {
      if (e->kind == SYM_PARAM || e->kind == SYM_VAR || e->kind == SYM_ARRAY) {
        const char *vname = e->tac_name ? e->tac_name : e->name;
        frame_add_local(f, vname, e->type,
                        e->kind == SYM_ARRAY || e->is_array_param,
                        e->array_size, e->is_array_param);
      }
    }
  }

  /* 3. Collect temporaries and infer their types from TAC in this function */
  for (const TACInstr *ins = start_ins; ins && ins != end_ins;
       ins = ins->next) {
    if (ins->kind == TAC_LABEL || ins->kind == TAC_GOTO ||
        ins->kind == TAC_FUNC_BEGIN || ins->kind == TAC_FUNC_END) {
      continue;
    }
    if (ins->kind != TAC_CALL)
      add_operand_slot(f, ins->arg1);
    if (ins->kind != TAC_CALL)
      add_operand_slot(f, ins->arg2);
    if (ins->kind != TAC_IF_FALSE && ins->res)
      add_operand_slot(f, ins->res);

    if (ins->res) {
      VarSlot *rs = frame_find(f, ins->res);
      if (rs && rs->type == TYPE_UNKNOWN) {
        if (ins->type != TYPE_UNKNOWN && ins->type != TYPE_ERROR) {
          rs->type = ins->type;
        } else if (ins->kind == TAC_ASSIGN) {
          rs->type = operand_type(f, ins->arg1);
        } else if (ins->kind == TAC_UNARY) {
          rs->type = (ins->op && strcmp(ins->op, "!") == 0)
                         ? TYPE_BOOL
                         : operand_type(f, ins->arg1);
        } else if (ins->kind == TAC_BINARY) {
          if (ins->op &&
              (strcmp(ins->op, "+") == 0 || strcmp(ins->op, "-") == 0 ||
               strcmp(ins->op, "*") == 0 || strcmp(ins->op, "/") == 0)) {
            DataType lt = operand_type(f, ins->arg1);
            DataType rt = operand_type(f, ins->arg2);
            rs->type =
                (lt == TYPE_FLOAT || rt == TYPE_FLOAT) ? TYPE_FLOAT : TYPE_INT;
          } else if (ins->op && strcmp(ins->op, "%") == 0) {
            rs->type = TYPE_INT;
          } else {
            rs->type = TYPE_BOOL;
          }
        } else if (ins->kind == TAC_CALL) {
          rs->type = lookup_func_ret(symtab, ins->arg1);
        }
      }
    }
  }

  /* Default any remaining unknown slots to int */
  for (int i = 0; i < f->count; i++) {
    if (f->slots[i].type == TYPE_UNKNOWN)
      f->slots[i].type = TYPE_INT;
  }

  /* Keep stack 16-byte aligned for System V AMD64 calls */
  f->stack_bytes = ((f->stack_bytes + 15) / 16) * 16;
}

/* --- Operand addressing & load/store helpers --- */

static void slot_mem(const VarSlot *s, char *buf, size_t sz) {
  if (s->is_global)
    snprintf(buf, sz, "[rel %s]", s->name);
  else
    snprintf(buf, sz, "[rbp - %d]", s->rbp_offset);
}

static void load_int_reg(AsmProgram *prog, Frame *f, ConstPool *str_pool,
                         const char *op, const char *reg) {
  if (!op || strcmp(op, "false") == 0) {
    emit(prog, "    xor %s, %s", reg, reg);
    return;
  }
  if (strcmp(op, "true") == 0) {
    emit(prog, "    mov %s, 1", reg);
    return;
  }
  if (is_int_lit(op) || is_char_lit(op)) {
    emit(prog, "    mov %s, %s", reg, op);
    return;
  }
  if (is_str_lit(op)) {
    const char *lbl = pool_add(str_pool, "str", op);
    emit(prog, "    lea %s, [rel %s]", reg, lbl);
    return;
  }
  char arr[128], idx[128];
  if (parse_array_ref(op, arr, sizeof(arr), idx, sizeof(idx))) {
    VarSlot *vs = frame_find(f, arr);
    load_int_reg(prog, f, str_pool, idx, "r11");
    if (vs && vs->is_array_param)
      emit(prog, "    mov r10, [rbp - %d]", vs->rbp_offset);
    else if (vs && vs->is_global)
      emit(prog, "    lea r10, [rel %s]", vs->name);
    else if (vs)
      emit(prog, "    lea r10, [rbp - %d]", vs->rbp_offset);
    else
      emit(prog, "    lea r10, [rel %s]", arr);
    emit(prog, "    mov %s, [r10 + r11*8]", reg);
    return;
  }
  VarSlot *vs = frame_find(f, op);
  if (vs && vs->is_array && !vs->is_array_param) {
    char mem[64];
    slot_mem(vs, mem, sizeof(mem));
    emit(prog, "    lea %s, %s", reg, mem);
  } else if (vs) {
    char mem[64];
    slot_mem(vs, mem, sizeof(mem));
    emit(prog, "    mov %s, %s", reg, mem);
  } else {
    emit(prog, "    mov %s, [rel %s]", reg, op);
  }
}

static void store_int_reg(AsmProgram *prog, Frame *f, ConstPool *str_pool,
                          const char *dst, const char *reg) {
  char arr[128], idx[128];
  if (parse_array_ref(dst, arr, sizeof(arr), idx, sizeof(idx))) {
    VarSlot *vs = frame_find(f, arr);
    load_int_reg(prog, f, str_pool, idx, "r11");
    if (vs && vs->is_array_param)
      emit(prog, "    mov r10, [rbp - %d]", vs->rbp_offset);
    else if (vs && vs->is_global)
      emit(prog, "    lea r10, [rel %s]", vs->name);
    else if (vs)
      emit(prog, "    lea r10, [rbp - %d]", vs->rbp_offset);
    else
      emit(prog, "    lea r10, [rel %s]", arr);
    emit(prog, "    mov [r10 + r11*8], %s", reg);
    return;
  }
  VarSlot *vs = frame_find(f, dst);
  if (vs) {
    char mem[64];
    slot_mem(vs, mem, sizeof(mem));
    emit(prog, "    mov %s, %s", mem, reg);
  } else {
    emit(prog, "    mov [rel %s], %s", dst, reg);
  }
}

static void load_float_reg(AsmProgram *prog, Frame *f, ConstPool *str_pool,
                           ConstPool *flt_pool, const char *op,
                           const char *xmm) {
  if (!op) {
    emit(prog, "    xorpd %s, %s", xmm, xmm);
    return;
  }
  if (is_float_lit(op)) {
    const char *lbl = pool_add(flt_pool, "flt", op);
    emit(prog, "    movsd %s, [rel %s]", xmm, lbl);
    return;
  }
  char arr[128], idx[128];
  if (parse_array_ref(op, arr, sizeof(arr), idx, sizeof(idx))) {
    VarSlot *vs = frame_find(f, arr);
    load_int_reg(prog, f, str_pool, idx, "r11");
    if (vs && vs->is_array_param)
      emit(prog, "    mov r10, [rbp - %d]", vs->rbp_offset);
    else if (vs && vs->is_global)
      emit(prog, "    lea r10, [rel %s]", vs->name);
    else if (vs)
      emit(prog, "    lea r10, [rbp - %d]", vs->rbp_offset);
    else
      emit(prog, "    lea r10, [rel %s]", arr);
    if (vs && vs->type == TYPE_FLOAT) {
      emit(prog, "    movsd %s, [r10 + r11*8]", xmm);
    } else {
      emit(prog, "    mov rax, [r10 + r11*8]");
      emit(prog, "    cvtsi2sd %s, rax", xmm);
    }
    return;
  }
  if (operand_type(f, op) == TYPE_FLOAT) {
    VarSlot *vs = frame_find(f, op);
    if (vs) {
      char mem[64];
      slot_mem(vs, mem, sizeof(mem));
      emit(prog, "    movsd %s, %s", xmm, mem);
    } else {
      emit(prog, "    movsd %s, [rel %s]", xmm, op);
    }
  } else {
    load_int_reg(prog, f, str_pool, op, "rax");
    emit(prog, "    cvtsi2sd %s, rax", xmm);
  }
}

static void store_float_reg(AsmProgram *prog, Frame *f, ConstPool *str_pool,
                            const char *dst, const char *xmm) {
  char arr[128], idx[128];
  if (parse_array_ref(dst, arr, sizeof(arr), idx, sizeof(idx))) {
    VarSlot *vs = frame_find(f, arr);
    load_int_reg(prog, f, str_pool, idx, "r11");
    if (vs && vs->is_array_param)
      emit(prog, "    mov r10, [rbp - %d]", vs->rbp_offset);
    else if (vs && vs->is_global)
      emit(prog, "    lea r10, [rel %s]", vs->name);
    else if (vs)
      emit(prog, "    lea r10, [rbp - %d]", vs->rbp_offset);
    else
      emit(prog, "    lea r10, [rel %s]", arr);
    emit(prog, "    movsd [r10 + r11*8], %s", xmm);
    return;
  }
  VarSlot *vs = frame_find(f, dst);
  if (vs) {
    char mem[64];
    slot_mem(vs, mem, sizeof(mem));
    emit(prog, "    movsd %s, %s", mem, xmm);
  } else {
    emit(prog, "    movsd [rel %s], %s", dst, xmm);
  }
}

static void collect_literals(const TACList *tac, ConstPool *str_pool,
                             ConstPool *flt_pool) {
  for (const TACInstr *ins = tac ? tac->head : NULL; ins; ins = ins->next) {
    const char *ops[2] = {ins->arg1, ins->arg2};
    for (int i = 0; i < 2; i++) {
      if (!ops[i])
        continue;
      if (is_str_lit(ops[i]))
        pool_add(str_pool, "str", ops[i]);
      else if (is_float_lit(ops[i]))
        pool_add(flt_pool, "flt", ops[i]);
    }
  }
}

static void emit_func_prologue(AsmProgram *prog, Frame *f,
                               const SymbolTable *symtab, const char *fn_name) {
  static const char *int_regs[6] = {"rdi", "rsi", "rdx", "rcx", "r8", "r9"};
  emit(prog, "%s:", fn_name);
  emit(prog, "    push rbp");
  emit(prog, "    mov rbp, rsp");
  if (f->stack_bytes > 0)
    emit(prog, "    sub rsp, %d", f->stack_bytes);

  /* Save incoming parameters from System V AMD64 registers into stack slots */
  const Scope *fn_scope = find_func_scope(symtab, fn_name);
  if (!fn_scope)
    return;

  int ireg = 0, freg = 0, stack_off = 16;
  for (const SymbolEntry *e = fn_scope->entries; e; e = e->next) {
    if (e->kind != SYM_PARAM)
      continue;
    const char *vname = e->tac_name ? e->tac_name : e->name;
    VarSlot *vs = frame_find(f, vname);
    if (!vs)
      continue;

    if (e->type == TYPE_FLOAT) {
      if (freg < 8) {
        emit(prog, "    movsd [rbp - %d], xmm%d    ; param %s", vs->rbp_offset,
             freg++, e->name);
      } else {
        emit(prog, "    movsd xmm0, [rbp + %d]", stack_off);
        emit(prog, "    movsd [rbp - %d], xmm0    ; param %s", vs->rbp_offset,
             e->name);
        stack_off += 8;
      }
    } else {
      if (ireg < 6) {
        emit(prog, "    mov [rbp - %d], %s    ; param %s", vs->rbp_offset,
             int_regs[ireg++], e->name);
      } else {
        emit(prog, "    mov rax, [rbp + %d]", stack_off);
        emit(prog, "    mov [rbp - %d], rax    ; param %s", vs->rbp_offset,
             e->name);
        stack_off += 8;
      }
    }
  }
}

static void emit_call_instr(AsmProgram *prog, Frame *f, ConstPool *str_pool,
                            ConstPool *flt_pool, const TACInstr *ins,
                            const char **pending_params, int param_count) {
  static const char *int_regs[6] = {"rdi", "rsi", "rdx", "rcx", "r8", "r9"};
  int int_args[32], flt_args[32], stack_args[32];
  int n_int = 0, n_flt = 0, n_stack = 0;

  for (int i = 0; i < param_count; i++) {
    DataType t = operand_type(f, pending_params[i]);
    if (t == TYPE_FLOAT) {
      if (n_flt < 8)
        flt_args[n_flt++] = i;
      else
        stack_args[n_stack++] = i;
    } else {
      if (n_int < 6)
        int_args[n_int++] = i;
      else
        stack_args[n_stack++] = i;
    }
  }

  int pad = (n_stack % 2 != 0) ? 8 : 0;
  if (pad)
    emit(prog, "    sub rsp, 8    ; align stack to 16 bytes");

  for (int i = n_stack - 1; i >= 0; i--) {
    const char *p = pending_params[stack_args[i]];
    if (operand_type(f, p) == TYPE_FLOAT) {
      load_float_reg(prog, f, str_pool, flt_pool, p, "xmm0");
      emit(prog, "    sub rsp, 8");
      emit(prog, "    movsd [rsp], xmm0");
    } else {
      load_int_reg(prog, f, str_pool, p, "rax");
      emit(prog, "    push rax");
    }
  }

  for (int i = 0; i < n_flt; i++) {
    char xmm[8];
    snprintf(xmm, sizeof(xmm), "xmm%d", i);
    load_float_reg(prog, f, str_pool, flt_pool, pending_params[flt_args[i]],
                   xmm);
  }
  for (int i = 0; i < n_int; i++) {
    load_int_reg(prog, f, str_pool, pending_params[int_args[i]], int_regs[i]);
  }

  if (strcmp(ins->arg1, "printf") == 0 || strcmp(ins->arg1, "scanf") == 0) {
    if (n_flt > 0)
      emit(prog, "    mov eax, %d", n_flt);
    else
      emit(prog, "    xor eax, eax");
  }

  emit(prog, "    call %s", ins->arg1);

  int cleanup = n_stack * 8 + pad;
  if (cleanup > 0)
    emit(prog, "    add rsp, %d", cleanup);

  if (ins->res) {
    if (operand_type(f, ins->res) == TYPE_FLOAT) {
      store_float_reg(prog, f, str_pool, ins->res, "xmm0");
    } else {
      store_int_reg(prog, f, str_pool, ins->res, "rax");
    }
  }
}

static void emit_body(AsmProgram *prog, Frame *f, ConstPool *str_pool,
                      ConstPool *flt_pool, const TACInstr *start_ins,
                      const TACInstr *end_ins) {
  const char *pending_params[32];
  int param_count = 0;

  for (const TACInstr *ins = start_ins; ins && ins != end_ins;
       ins = ins->next) {
    switch (ins->kind) {
    case TAC_FUNC_BEGIN:
    case TAC_FUNC_END:
      break;

    case TAC_LABEL:
      emit(prog, ".%s:", ins->res);
      break;

    case TAC_GOTO:
      emit(prog, "    jmp .%s", ins->res);
      break;

    case TAC_IF_FALSE:
      load_int_reg(prog, f, str_pool, ins->arg1, "rax");
      emit(prog, "    cmp rax, 0");
      emit(prog, "    je .%s", ins->res);
      break;

    case TAC_ASSIGN:
      if (operand_type(f, ins->res) == TYPE_FLOAT) {
        load_float_reg(prog, f, str_pool, flt_pool, ins->arg1, "xmm0");
        store_float_reg(prog, f, str_pool, ins->res, "xmm0");
      } else {
        load_int_reg(prog, f, str_pool, ins->arg1, "rax");
        store_int_reg(prog, f, str_pool, ins->res, "rax");
      }
      break;

    case TAC_UNARY:
      if (ins->op && strcmp(ins->op, "-") == 0 &&
          operand_type(f, ins->arg1) == TYPE_FLOAT) {
        load_float_reg(prog, f, str_pool, flt_pool, ins->arg1, "xmm1");
        emit(prog, "    xorpd xmm0, xmm0");
        emit(prog, "    subsd xmm0, xmm1");
        store_float_reg(prog, f, str_pool, ins->res, "xmm0");
      } else if (ins->op && strcmp(ins->op, "&") == 0) {
        VarSlot *vs = frame_find(f, ins->arg1);
        if (vs) {
          char mem[64];
          slot_mem(vs, mem, sizeof(mem));
          emit(prog, "    lea rax, %s", mem);
        } else {
          emit(prog, "    lea rax, [rel %s]", ins->arg1);
        }
        store_int_reg(prog, f, str_pool, ins->res, "rax");
      } else {
        load_int_reg(prog, f, str_pool, ins->arg1, "rax");
        if (ins->op && strcmp(ins->op, "-") == 0) {
          emit(prog, "    neg rax");
        } else {
          emit(prog, "    cmp rax, 0");
          emit(prog, "    sete al");
          emit(prog, "    movzx rax, al");
        }
        store_int_reg(prog, f, str_pool, ins->res, "rax");
      }
      break;

    case TAC_BINARY: {
      DataType lt = operand_type(f, ins->arg1);
      DataType rt = operand_type(f, ins->arg2);
      if (ins->type == TYPE_FLOAT || lt == TYPE_FLOAT || rt == TYPE_FLOAT) {
        load_float_reg(prog, f, str_pool, flt_pool, ins->arg1, "xmm0");
        load_float_reg(prog, f, str_pool, flt_pool, ins->arg2, "xmm1");
        if (strcmp(ins->op, "+") == 0) {
          emit(prog, "    addsd xmm0, xmm1");
          store_float_reg(prog, f, str_pool, ins->res, "xmm0");
        } else if (strcmp(ins->op, "-") == 0) {
          emit(prog, "    subsd xmm0, xmm1");
          store_float_reg(prog, f, str_pool, ins->res, "xmm0");
        } else if (strcmp(ins->op, "*") == 0) {
          emit(prog, "    mulsd xmm0, xmm1");
          store_float_reg(prog, f, str_pool, ins->res, "xmm0");
        } else if (strcmp(ins->op, "/") == 0) {
          emit(prog, "    divsd xmm0, xmm1");
          store_float_reg(prog, f, str_pool, ins->res, "xmm0");
        } else {
          const char *setcc = "sete";
          if (strcmp(ins->op, "<") == 0)
            setcc = "setb";
          else if (strcmp(ins->op, ">") == 0)
            setcc = "seta";
          else if (strcmp(ins->op, "<=") == 0)
            setcc = "setbe";
          else if (strcmp(ins->op, ">=") == 0)
            setcc = "setae";
          else if (strcmp(ins->op, "!=") == 0)
            setcc = "setne";
          emit(prog, "    ucomisd xmm0, xmm1");
          emit(prog, "    %s al", setcc);
          emit(prog, "    movzx rax, al");
          store_int_reg(prog, f, str_pool, ins->res, "rax");
        }
        break;
      }

      load_int_reg(prog, f, str_pool, ins->arg1, "rax");
      load_int_reg(prog, f, str_pool, ins->arg2, "r11");
      if (strcmp(ins->op, "+") == 0)
        emit(prog, "    add rax, r11");
      else if (strcmp(ins->op, "-") == 0)
        emit(prog, "    sub rax, r11");
      else if (strcmp(ins->op, "*") == 0)
        emit(prog, "    imul rax, r11");
      else if (strcmp(ins->op, "/") == 0) {
        emit(prog, "    cqo");
        emit(prog, "    idiv r11");
      } else if (strcmp(ins->op, "%") == 0) {
        emit(prog, "    cqo");
        emit(prog, "    idiv r11");
        emit(prog, "    mov rax, rdx");
      } else if (strcmp(ins->op, "&&") == 0)
        emit(prog, "    and rax, r11");
      else if (strcmp(ins->op, "||") == 0)
        emit(prog, "    or rax, r11");
      else {
        const char *setcc = "sete";
        if (strcmp(ins->op, "<") == 0)
          setcc = "setl";
        else if (strcmp(ins->op, ">") == 0)
          setcc = "setg";
        else if (strcmp(ins->op, "<=") == 0)
          setcc = "setle";
        else if (strcmp(ins->op, ">=") == 0)
          setcc = "setge";
        else if (strcmp(ins->op, "!=") == 0)
          setcc = "setne";
        emit(prog, "    cmp rax, r11");
        emit(prog, "    %s al", setcc);
        emit(prog, "    movzx rax, al");
      }
      store_int_reg(prog, f, str_pool, ins->res, "rax");
      break;
    }

    case TAC_PARAM:
      if (param_count < 32)
        pending_params[param_count++] = ins->arg1;
      break;

    case TAC_CALL:
      emit_call_instr(prog, f, str_pool, flt_pool, ins, pending_params,
                      param_count);
      param_count = 0;
      break;

    case TAC_RETURN:
      if (ins->arg1) {
        if (f->func_ret == TYPE_FLOAT) {
          load_float_reg(prog, f, str_pool, flt_pool, ins->arg1, "xmm0");
        } else {
          load_int_reg(prog, f, str_pool, ins->arg1, "rax");
        }
      }
      emit(prog, "    mov rsp, rbp");
      emit(prog, "    pop rbp");
      emit(prog, "    ret");
      break;

    case TAC_PRINT: {
      DataType pt = (ins->type != TYPE_UNKNOWN && ins->type != TYPE_ERROR)
                        ? ins->type
                        : operand_type(f, ins->arg1);
      if (pt == TYPE_FLOAT) {
        emit(prog, "    lea rdi, [rel fmt_float]");
        load_float_reg(prog, f, str_pool, flt_pool, ins->arg1, "xmm0");
        emit(prog, "    mov eax, 1");
        emit(prog, "    call printf");
      } else if (pt == TYPE_STRING) {
        emit(prog, "    lea rdi, [rel fmt_str]");
        load_int_reg(prog, f, str_pool, ins->arg1, "rsi");
        emit(prog, "    xor eax, eax");
        emit(prog, "    call printf");
      } else {
        emit(prog, "    lea rdi, [rel fmt_int]");
        load_int_reg(prog, f, str_pool, ins->arg1, "rsi");
        emit(prog, "    xor eax, eax");
        emit(prog, "    call printf");
      }
      break;
    }

    case TAC_READ: {
      VarSlot *vs = frame_find(f, ins->arg1);
      char mem[64];
      if (vs)
        slot_mem(vs, mem, sizeof(mem));
      else
        snprintf(mem, sizeof(mem), "[rel %s]", ins->arg1);

      if (vs && vs->type == TYPE_FLOAT) {
        emit(prog, "    lea rdi, [rel fmt_in_f]");
      } else {
        emit(prog, "    lea rdi, [rel fmt_in_i]");
      }
      emit(prog, "    lea rsi, %s", mem);
      emit(prog, "    xor eax, eax");
      emit(prog, "    call scanf");
      break;
    }
    }
  }
}

AsmProgram *codegen_x86_64(const TACList *tac, const SymbolTable *symtab) {
  AsmProgram *prog = (AsmProgram *)calloc(1, sizeof(AsmProgram));
  if (!prog)
    exit(EXIT_FAILURE);

  ConstPool str_pool = {0};
  ConstPool flt_pool = {0};
  collect_literals(tac, &str_pool, &flt_pool);

  emit(prog, "; Target: x86-64 Assembly (NASM, System V AMD64 ABI)");
  emit(prog, "section .data");
  emit(prog, "    fmt_int   db \"%%ld\", 10, 0");
  emit(prog, "    fmt_float db \"%%g\", 10, 0");
  emit(prog, "    fmt_str   db \"%%s\", 10, 0");
  emit(prog, "    fmt_in_i  db \"%%ld\", 0");
  emit(prog, "    fmt_in_f  db \"%%lf\", 0");

  /* Emit string and float literal constants */
  for (int i = 0; i < str_pool.count; i++) {
    char nasm_str[512];
    format_nasm_string(str_pool.items[i].value, nasm_str, sizeof(nasm_str));
    emit(prog, "    %-10s db %s", str_pool.items[i].label, nasm_str);
  }
  for (int i = 0; i < flt_pool.count; i++) {
    emit(prog, "    %-10s dq %s", flt_pool.items[i].label,
         flt_pool.items[i].value);
  }

  /* Emit only true global variables/arrays in .data; locals/params/temps live
   * on the stack */
  for (const Scope *s = symtab ? symtab->all_scopes_head : NULL; s;
       s = s->next_all) {
    if (s->depth != 0)
      continue;
    for (const SymbolEntry *e = s->entries; e; e = e->next) {
      const char *vname = e->tac_name ? e->tac_name : e->name;
      if (e->kind == SYM_VAR) {
        emit(prog, "    %-10s dq 0    ; global %s", vname, type_name(e->type));
      } else if (e->kind == SYM_ARRAY) {
        int sz = e->array_size > 0 ? e->array_size : 1;
        emit(prog, "    %-10s times %d dq 0    ; global %s[%d]", vname, sz,
             type_name(e->type), sz);
      }
    }
  }

  emit(prog, "");
  emit(prog, "section .text");
  emit(prog, "    extern printf, scanf");
  emit(prog, "    global main");
  emit(prog, "");

  int has_func = 0;
  for (const TACInstr *ins = tac ? tac->head : NULL; ins; ins = ins->next) {
    if (ins->kind == TAC_FUNC_BEGIN) {
      has_func = 1;
      break;
    }
  }

  if (!has_func) {
    Frame f;
    build_frame(&f, symtab, NULL, tac ? tac->head : NULL, NULL);
    emit(prog, "main:");
    emit(prog, "    push rbp");
    emit(prog, "    mov rbp, rsp");
    if (f.stack_bytes > 0)
      emit(prog, "    sub rsp, %d", f.stack_bytes);
    emit_body(prog, &f, &str_pool, &flt_pool, tac ? tac->head : NULL, NULL);
    emit(prog, "    xor eax, eax");
    emit(prog, "    mov rsp, rbp");
    emit(prog, "    pop rbp");
    emit(prog, "    ret");
    frame_free(&f);
  } else {
    TACList global_inits = {NULL, NULL, 0, 0};
    int in_fn = 0;
    for (const TACInstr *ins = tac ? tac->head : NULL; ins; ins = ins->next) {
      if (ins->kind == TAC_FUNC_BEGIN) {
        in_fn = 1;
        continue;
      }
      if (ins->kind == TAC_FUNC_END) {
        in_fn = 0;
        continue;
      }
      if (!in_fn) {
        TACInstr *copy = (TACInstr *)calloc(1, sizeof(TACInstr));
        if (!copy)
          exit(EXIT_FAILURE);
        *copy = *ins;
        copy->next = NULL;
        if (!global_inits.head)
          global_inits.head = global_inits.tail = copy;
        else {
          global_inits.tail->next = copy;
          global_inits.tail = copy;
        }
      }
    }

    const TACInstr *cur = tac ? tac->head : NULL;
    while (cur) {
      if (cur->kind == TAC_FUNC_BEGIN) {
        const TACInstr *end = cur->next;
        while (end && end->kind != TAC_FUNC_END)
          end = end->next;

        Frame f;
        build_frame(&f, symtab, cur->res, cur->next, end);
        if (strcmp(cur->res, "main") == 0 && global_inits.head) {
          for (const TACInstr *gi = global_inits.head; gi; gi = gi->next) {
            if (gi->kind != TAC_CALL)
              add_operand_slot(&f, gi->arg1);
            if (gi->kind != TAC_CALL)
              add_operand_slot(&f, gi->arg2);
            if (gi->kind != TAC_IF_FALSE && gi->res)
              add_operand_slot(&f, gi->res);
          }
          f.stack_bytes = ((f.stack_bytes + 15) / 16) * 16;
        }
        emit_func_prologue(prog, &f, symtab, cur->res);
        if (strcmp(cur->res, "main") == 0 && global_inits.head) {
          emit_body(prog, &f, &str_pool, &flt_pool, global_inits.head, NULL);
        }
        emit_body(prog, &f, &str_pool, &flt_pool, cur->next, end);
        emit(prog, "    mov rsp, rbp");
        emit(prog, "    pop rbp");
        emit(prog, "    ret");
        emit(prog, "");
        frame_free(&f);

        cur = end ? end->next : NULL;
      } else {
        cur = cur->next;
      }
    }

    TACInstr *gi = global_inits.head;
    while (gi) {
      TACInstr *nxt = gi->next;
      free(gi);
      gi = nxt;
    }
  }

  pool_free(&str_pool);
  pool_free(&flt_pool);
  return prog;
}

void codegen_print(const AsmProgram *prog, FILE *out) {
  for (const AsmLine *l = prog ? prog->head : NULL; l; l = l->next) {
    fprintf(out, "%s\n", l->text);
  }
}

void codegen_print_json(const AsmProgram *prog, FILE *out) {
  fputc('[', out);
  int first = 1;
  for (const AsmLine *l = prog ? prog->head : NULL; l; l = l->next) {
    if (!first)
      fputc(',', out);
    json_print_str(out, l->text);
    first = 0;
  }
  fputc(']', out);
}

void codegen_free(AsmProgram *prog) {
  if (!prog)
    return;
  AsmLine *l = prog->head;
  while (l) {
    AsmLine *nxt = l->next;
    free(l->text);
    free(l);
    l = nxt;
  }
  free(prog);
}
