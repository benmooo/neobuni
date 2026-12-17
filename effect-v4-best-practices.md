# Effect v4：最佳实践与完整使用指南

> 本文以 Effect v4
> 为目标，介绍核心编程模型、Schema、错误处理、依赖注入、并发、资源管理、状态、Stream、Queue、可观测性、测试与项目架构。
>
> **版本提示：** Effect v4 仍在持续演进。具体 API
> 名称、包版本和稳定性标记，请以安装版本的官方文档与 TypeScript
> 类型定义为准。不要直接把 v3 示例当作 v4 示例使用。

## 目录

1.  [设计理念](#1-设计理念)
2.  [安装与 TypeScript 配置](#2-安装与-typescript-配置)
3.  [Effect 类型与执行模型](#3-effect-类型与执行模型)
4.  [Effect.gen、pipe 与 Effect.fn](#4-effectgenpipe-与-effectfn)
5.  [Schema：运行时验证](#5-schema运行时验证)
6.  [错误处理](#6-错误处理)
7.  [Context.Service 与 Layer](#7-contextservice-与-layer)
8.  [接入 Promise 与现有库](#8-接入-promise-与现有库)
9.  [并发、超时与重试](#9-并发超时与重试)
10. [资源生命周期与 Scope](#10-资源生命周期与-scope)
11. [状态管理](#11-状态管理)
12. [Stream：持续数据处理](#12-stream持续数据处理)
13. [Queue、PubSub 与后台任务](#13-queuepubsub-与后台任务)
14. [日志、Tracing 与 Metrics](#14-日志tracing-与-metrics)
15. [测试](#15-测试)
16. [HTTP/API 与应用边界](#16-httpapi-与应用边界)
17. [推荐项目结构](#17-推荐项目结构)
18. [常用 API 速查](#18-常用-api-速查)
19. [生产实践规范与反模式](#19-生产实践规范与反模式)
20. [v3 到 v4 的迁移注意事项](#20-v3-到-v4-的迁移注意事项)
21. [学习路径与官方资源](#21-学习路径与官方资源)

------------------------------------------------------------------------

## 1. 设计理念

Effect 不只是 Promise 的替代品，更是一套用于组织 TypeScript
应用的编程模型。

核心目标：

-   **显式依赖**：函数需要什么服务，由类型表达。
-   **显式错误**：可预期的失败进入类型系统。
-   **可组合**：小操作可以组合成业务工作流。
-   **可测试**：通过替换 Layer 测试应用逻辑。
-   **资源安全**：连接、文件句柄、事务等有明确生命周期。
-   **结构化并发**：并发任务具有明确的父子关系和取消语义。
-   **可观测**：日志、Tracing、Metrics 可以融入程序结构。

建议采用以下分层：

``` text
┌─────────────────────────────────────┐
│             Domain                  │
│  业务规则 / Schema / Domain Errors   │
└──────────────────┬──────────────────┘
                   │
┌──────────────────▼──────────────────┐
│            Application              │
│   Use Cases / Effect Workflows       │
│   Service Contracts / Orchestration │
└──────────────────┬──────────────────┘
                   │
┌──────────────────▼──────────────────┐
│          Infrastructure             │
│  Database / HTTP / Files / Queue     │
│  External APIs / Platform Adapters  │
└──────────────────┬──────────────────┘
                   │
┌──────────────────▼──────────────────┐
│              Runtime                │
│    Layer Composition / Execution    │
└─────────────────────────────────────┘
```

不要为了使用 Effect 而把所有函数都包装成
Effect。确定性的转换逻辑继续使用普通 TypeScript
函数；只有涉及副作用、依赖、失败、并发或资源管理时，Effect
才真正发挥价值。

## 2. 安装与 TypeScript 配置

按实际使用场景安装包。Effect v4 的核心 API 主要从 `effect`
引入；平台、SQL 等集成仍可能需要独立包。

``` bash
pnpm add effect@^4

# 按需安装
pnpm add @effect/platform-node@^4
pnpm add @effect/sql-pg@^4

# 测试集成按需安装
pnpm add -D @effect/vitest@^4
```

示例 TypeScript 配置：

``` json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "exactOptionalPropertyTypes": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "verbatimModuleSyntax": true
  }
}
```

注意：

-   使用与所安装 Effect v4 版本兼容的 TypeScript 版本。
-   Effect 生态包尽量保持版本一致。
-   以官方文档、包的类型定义和 release notes 为准，不要假设所有 v4
    模块都具有相同稳定性。

## 3. Effect 类型与执行模型

Effect 的核心类型可以理解为：

``` ts
Effect<Success, Error, Requirements>
```

  参数             含义             示例
  ---------------- ---------------- ------------------
  `Success`        成功时产出的值   `User`
  `Error`          类型化错误通道   `UserNotFound`
  `Requirements`   执行所需依赖     `UserRepository`

例如：

``` ts
Effect<User, UserNotFound, UserRepository>
```

表示程序可能成功返回 `User`，可能以 `UserNotFound` 失败，并且需要
`UserRepository` 才能运行。

### 3.1 构造 Effect

``` ts
import { Effect } from "effect"

// 已知值
const success = Effect.succeed(42)

// 延迟执行同步副作用
const random = Effect.sync(() => Math.random())

// Promise 按不会 reject 的契约处理
const request = Effect.promise(() => fetch("/api/users"))

// 同步异常进入错误通道
const parsed = Effect.try({
  try: () => JSON.parse('{"ok":true}'),
  catch: (cause) => new Error(String(cause))
})

// Promise rejection 进入错误通道
const safeRequest = Effect.tryPromise({
  try: () => fetch("/api/users"),
  catch: (cause) => new Error(String(cause))
})

// 显式失败
const failure = Effect.fail(new Error("Something went wrong"))
```

常见构造器：

  API                   用途
  --------------------- -----------------------------
  `Effect.succeed`      已有的成功值
  `Effect.sync`         延迟执行同步副作用
  `Effect.try`          可能抛异常的同步代码
  `Effect.promise`      Promise，按不会 reject 处理
  `Effect.tryPromise`   可能 reject 的 Promise
  `Effect.fail`         显式构造 typed failure
  `Effect.suspend`      延迟构造另一个 Effect

不要写：

``` ts
// 错误：函数在 Effect.succeed 被调用前就执行了
const bad = Effect.succeed(doSomething())
```

应写：

``` ts
const good = Effect.sync(() => doSomething())
```

### 3.2 构造与执行分离

``` ts
const program = Effect.gen(function* () {
  const user = yield* getUser(1)
  return user.name
})

// 在应用边界执行
const name = await Effect.runPromise(program)
```

把 Effect 看作程序描述：

1.  **构造**：描述要做什么。
2.  **组合**：连接多个计算。
3.  **提供依赖**：通过 Layer 满足 Requirements。
4.  **执行**：在受控边界运行。

不要在每个 service 方法内部调用 `Effect.runPromise`。

## 4. Effect.gen、pipe 与 Effect.fn

### 4.1 Effect.gen：顺序工作流

``` ts
import { Effect } from "effect"

const validateUser = (id: number) =>
  Effect.succeed(id > 0)

const fetchUser = (id: number) =>
  Effect.succeed({ id, name: "Alice" })

const fetchPermissions = (id: number) =>
  Effect.succeed(["read", "write"])

const program = Effect.gen(function* () {
  const valid = yield* validateUser(1)

  if (!valid) {
    return yield* Effect.fail(new Error("Invalid user"))
  }

  const user = yield* fetchUser(1)
  const permissions = yield* fetchPermissions(user.id)

  return { ...user, permissions }
})
```

`yield*` 让 Effect 工作流具有接近命令式代码的可读性，同时保留组合模型。

### 4.2 pipe：简单的函数式组合

``` ts
const normalizeName = (name: string) =>
  Effect.succeed(name).pipe(
    Effect.map((value) => value.trim()),
    Effect.map((value) => value.toLowerCase())
  )
```

### 4.3 Effect.fn：命名可观测操作

``` ts
const getUser = Effect.fn("UserService.getUser")(
  function* (id: number) {
    yield* Effect.logDebug(`Fetching user: ${id}`)
    return yield* fetchUser(id)
  }
)
```

推荐规则：

-   纯转换：普通函数。
-   简单 Effect 转换：`pipe`。
-   多步骤业务流程：`Effect.gen`。
-   需要命名、复用和追踪的业务操作：考虑 `Effect.fn`。

## 5. Schema：运行时验证

TypeScript 类型在运行时会被擦除。来自
HTTP、IPC、数据库、配置文件和第三方 API 的数据都应该被视为
`unknown`，经过验证后再进入领域逻辑。

### 5.1 定义 Schema 并推导类型

``` ts
import { Schema } from "effect"

const User = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  email: Schema.String,
  age: Schema.Finite
})

type User = typeof User.Type
```

不要同时手写一份重复的 interface，除非有明确理由。

### 5.2 约束字段

``` ts
const CreateUserInput = Schema.Struct({
  name: Schema.NonEmptyString,
  email: Schema.String,
  age: Schema.Int.check(
    Schema.isGreaterThanOrEqualTo(18)
  )
})
```

具体 refinement/check helper 请以当前 v4 版本为准。

### 5.3 解码不可信数据

``` ts
const decodeUser = Schema.decodeUnknownEffect(User)

const program = Effect.gen(function* () {
  const raw: unknown = JSON.parse(
    '{"id":1,"name":"Alice","email":"alice@example.com","age":25}'
  )

  const user = yield* decodeUser(raw)
  return user.name
})
```

### 5.4 外部表示与内部表示

数据库或外部 API 可能以字符串表示数字。Schema
可以描述编码与解码之间的转换：

``` ts
const Age = Schema.FiniteFromString

const UserFromDatabase = Schema.Struct({
  id: Schema.Number,
  age: Age
})

type User = typeof UserFromDatabase.Type
type UserRow = typeof UserFromDatabase.Encoded
```

典型使用边界：

-   HTTP 请求与响应
-   Electron IPC 消息
-   数据库记录
-   环境变量
-   文件与配置
-   第三方 API
-   序列化与反序列化

原则：外部数据先验证，再进入内部领域模型。

## 6. 错误处理

### 6.1 为预期失败定义 tagged errors

``` ts
import { Schema } from "effect"

class UserNotFound
  extends Schema.TaggedErrorClass<UserNotFound>()(
    "UserNotFound",
    {
      userId: Schema.Number
    }
  ) {}

class EmailAlreadyExists
  extends Schema.TaggedErrorClass<EmailAlreadyExists>()(
    "EmailAlreadyExists",
    {
      email: Schema.String
    }
  ) {}
```

Tagged error 具有稳定的 `_tag`，可以携带结构化上下文。

### 6.2 显式失败

``` ts
const findUser = (id: number) =>
  Effect.gen(function* () {
    if (id <= 0) {
      return yield* new UserNotFound({ userId: id })
    }

    return { id, name: "Alice" }
  })
```

### 6.3 按 tag 恢复

``` ts
const program = findUser(-1).pipe(
  Effect.catchTag("UserNotFound", (error) =>
    Effect.succeed({
      id: error.userId,
      name: "Anonymous"
    })
  )
)
```

处理多个错误时，可以使用 `Effect.catchTags`：

``` ts
const program = findUser(1).pipe(
  Effect.catchTags({
    UserNotFound: (error) =>
      Effect.succeed({
        id: error.userId,
        name: "Anonymous"
      }),

    EmailAlreadyExists: () =>
      Effect.succeed({
        id: 0,
        name: "Existing user"
      })
  })
)
```

### 6.4 在边界转换错误

Infrastructure 层可以了解数据库错误，Application
层则不一定需要了解具体数据库驱动。

``` ts
class DatabaseError
  extends Schema.TaggedErrorClass<DatabaseError>()(
    "DatabaseError",
    {
      message: Schema.String
    }
  ) {}

const getUserFromDatabase = (id: number) =>
  databaseFindUser(id).pipe(
    Effect.mapError((cause) =>
      new DatabaseError({
        message: String(cause)
      })
    )
  )
```

生产代码中应尽量保留原始 cause，而不是只保留 `String(cause)`。

### 6.5 区分预期失败与 defect

  情况             建议
  ---------------- ----------------------------
  用户不存在       Typed domain error
  请求参数无效     Schema validation error
  权限不足         Typed authorization error
  数据库不可用     Typed infrastructure error
  编程逻辑 bug     Defect
  意外 null 访问   Defect

不要把所有未知异常都转换成普通业务错误。Effect 的 Cause 模型还包含
defect 和 interruption。

## 7. Context.Service 与 Layer

这是 Effect 的核心架构能力之一。

-   `Context.Service`：定义依赖契约。
-   `Layer`：提供具体实现，并组合依赖。

### 7.1 定义 Repository 服务

``` ts
import { Context, Effect } from "effect"

interface User {
  readonly id: number
  readonly name: string
}

interface NewUser {
  readonly name: string
}

class UserRepository extends Context.Service<
  UserRepository,
  {
    readonly findById: (
      id: number
    ) => Effect.Effect<User | null, DatabaseError>

    readonly insert: (
      user: NewUser
    ) => Effect.Effect<User, DatabaseError>
  }
>()("app/UserRepository") {}
```

服务契约只描述能力，不依赖 Prisma、Drizzle、PostgreSQL 或 SQLite。

### 7.2 提供测试实现

``` ts
import { Effect, Layer } from "effect"

const UserRepositoryTest = Layer.succeed(
  UserRepository,
  {
    findById: (id) =>
      Effect.succeed(
        id === 1
          ? { id: 1, name: "Alice" }
          : null
      ),

    insert: (user) =>
      Effect.succeed({
        id: 2,
        ...user
      })
  }
)
```

### 7.3 消费服务

``` ts
const getUser = (id: number) =>
  Effect.gen(function* () {
    const repository = yield* UserRepository
    const user = yield* repository.findById(id)

    if (user === null) {
      return yield* new UserNotFound({ userId: id })
    }

    return user
  })
```

概念上的类型：

``` ts
Effect<User, UserNotFound | DatabaseError, UserRepository>
```

### 7.4 依赖其他服务的 Live Layer

假设 `Database` 是另一个 Effect service：

``` ts
const UserRepositoryLive = Layer.effect(
  UserRepository,
  Effect.gen(function* () {
    const db = yield* Database

    return {
      findById: (id: number) => db.findUserById(id),
      insert: (user: NewUser) => db.insertUser(user)
    }
  })
)
```

Repository 的实现依赖 Database，但调用者只依赖 UserRepository。

### 7.5 Layer 组合

``` ts
const AppLayer = Layer.mergeAll(
  DatabaseLive,
  UserRepositoryLive,
  EmailServiceLive
)
```

如果某个 Layer 需要其他 Layer 提供依赖，应通过 `Layer.provide`
或应用根部的组合显式满足依赖。注意确认组合后的 Requirements
已经全部消除。

### 7.6 服务组织建议

可以将服务契约、默认实现和 Layer
放在同一模块，或按团队习惯分离。重点是依赖方向清晰：

``` text
Application Service
       |
       v
Repository Contract
       ^
       |
Infrastructure Adapter
       |
       v
Database Driver
```

Domain 不应该导入 Infrastructure。

## 8. 接入 Promise 与现有库

不需要重写整个基础设施。可以在 adapter 边界包装现有 Promise API。

### 8.1 Prisma 示例

``` ts
const findUserById = (id: number) =>
  Effect.tryPromise({
    try: () =>
      prisma.user.findUnique({
        where: { id }
      }),

    catch: (cause) =>
      new DatabaseError({
        message: String(cause)
      })
  })
```

### 8.2 封装可复用 adapter

``` ts
const fromPromise = <A>(
  operation: () => Promise<A>
) =>
  Effect.tryPromise({
    try: operation,
    catch: (cause) =>
      new DatabaseError({
        message: String(cause)
      })
  })
```

使用：

``` ts
const getUser = (id: number) =>
  fromPromise(() =>
    prisma.user.findUnique({
      where: { id }
    })
  )
```

注意：不要丢失有价值的错误信息。生产环境应考虑保留原始
cause、错误码和可诊断上下文。

## 9. 并发、超时与重试

### 9.1 顺序执行

``` ts
const dashboard = Effect.gen(function* () {
  const user = yield* getUser(1)
  const orders = yield* getOrders(1)
  const statistics = yield* getStatistics(1)

  return { user, orders, statistics }
})
```

三个操作互相依赖或必须顺序执行时，使用这种方式。

### 9.2 并行执行

``` ts
const dashboard = Effect.gen(function* () {
  const [user, orders, statistics] = yield* Effect.all(
    [
      getUser(1),
      getOrders(1),
      getStatistics(1)
    ],
    { concurrency: "unbounded" }
  )

  return { user, orders, statistics }
})
```

只有在操作互相独立时才并行化。

### 9.3 限制并发

``` ts
const processMerchants = (merchants: Merchant[]) =>
  Effect.forEach(
    merchants,
    (merchant) => processMerchant(merchant),
    { concurrency: 10 }
  )
```

适用于 API rate limit、数据库连接池、批处理和第三方服务调用。

### 9.4 Race

``` ts
const result = Effect.race(
  fetchFromPrimary(),
  fetchFromBackup()
)
```

适合竞争式读取。确保失败或被取消的操作没有留下不可逆副作用。

### 9.5 Timeout

``` ts
const request = fetchUser(1).pipe(
  Effect.timeout("3 seconds")
)
```

### 9.6 Retry

``` ts
import { Effect, Schedule } from "effect"

const request = fetchUser(1).pipe(
  Effect.retry(
    Schedule.exponential("500 millis").pipe(
      Schedule.compose(Schedule.recurs(4))
    )
  )
)
```

也可以按错误筛选：

``` ts
const request = fetchUser(1).pipe(
  Effect.retry({
    times: 3,
    while: (error) => error._tag === "DatabaseError"
  })
)
```

重试原则：

-   只重试真正可能恢复的错误。
-   不重试参数错误、权限错误和资源不存在等确定性失败。
-   写操作要考虑幂等性。
-   设置最大次数、退避策略和总超时。
-   对第三方 API 同时考虑限流与熔断。

## 10. 资源生命周期与 Scope

数据库连接、文件句柄、WebSocket、事务等资源需要确定的释放时机。

### 10.1 acquireRelease

``` ts
const connection = Effect.acquireRelease(
  Effect.tryPromise({
    try: () => connect(),
    catch: (cause) =>
      new DatabaseError({
        message: String(cause)
      })
  }),

  (connection) =>
    Effect.promise(() => connection.close())
)
```

在 Scope 内使用：

``` ts
const program = Effect.scoped(
  Effect.gen(function* () {
    const db = yield* connection
    return yield* performQuery(db)
  })
)
```

Scope 结束时会执行 release，包括正常完成、失败或中断等情况。

### 10.2 事务

实际应用优先使用数据库集成提供的事务 API，或封装为能保证 rollback 的
scoped transaction abstraction。

不要只写：

``` ts
const transaction = yield* beginTransaction
yield* debitAccount(transaction)
yield* creditAccount(transaction)
yield* commitTransaction(transaction)
```

因为中途失败时还需要保证 rollback
和连接释放。资源生命周期应由可靠的事务抽象管理。

## 11. 状态管理

### 11.1 Ref

``` ts
const program = Effect.gen(function* () {
  const counter = yield* Ref.make(0)

  yield* Ref.update(counter, (n) => n + 1)
  yield* Ref.update(counter, (n) => n + 1)

  return yield* Ref.get(counter)
})
```

`Ref` 用于 Effect 程序内部的并发安全状态访问。不要把它当作持久化数据库。

### 11.2 SynchronizedRef

对于并发 read-modify-write，需要使用 `SynchronizedRef`
提供的原子修改能力。具体 API 以当前 v4 类型定义为准。

### 11.3 SubscriptionRef

适合需要订阅状态变化的场景，例如任务状态、运行时状态和进度通知。

``` ts
import { Effect, SubscriptionRef, Stream } from "effect"

const program = Effect.gen(function* () {
  const status = yield* SubscriptionRef.make("idle")

  const updates = Stream.fromSubscriptionRef(status)

  yield* SubscriptionRef.set(status, "processing")
  yield* SubscriptionRef.set(status, "completed")

  return updates
})
```

应在实际消费流的 Fiber/Scope 中运行订阅。不要假设仅创建 Stream
就会自动消费所有事件。

## 12. Stream：持续数据处理

如果 Effect 表示一次计算，Stream 可以表示一串随时间产生的数据。

适用场景：

-   SSE、WebSocket
-   AI token streaming
-   文件处理
-   事件流水线
-   大数据集处理
-   后台任务

### 12.1 创建与转换

``` ts
import { Stream } from "effect"

const numbers = Stream.fromIterable([1, 2, 3, 4, 5])

const result = numbers.pipe(
  Stream.filter((n) => n % 2 === 0),
  Stream.map((n) => n * 10)
)
```

### 12.2 消费 Stream

``` ts
const collected = Stream.runCollect(result)
```

`runCollect`
会收集所有值，适合有限且规模可控的流。对无限流或大流，不要全部收集到内存。

``` ts
const program = Stream.runForEach(
  result,
  (value) => Effect.log(`Received: ${value}`)
)
```

### 12.3 带并发的异步处理

``` ts
const users = Stream.fromIterable([1, 2, 3, 4, 5]).pipe(
  Stream.mapEffect(
    (id) => fetchUser(id),
    { concurrency: 5 }
  )
)
```

### 12.4 错误处理

可以在 Stream
层恢复，也可以在每个元素的处理函数内部处理单项错误。两者语义不同：前者可能改变整个流的失败行为，后者更适合逐项容错。

## 13. Queue、PubSub 与后台任务

### 13.1 Queue

Queue 用于 Fiber 之间异步通信。

``` ts
import { Effect, Queue } from "effect"

const program = Effect.gen(function* () {
  const queue = yield* Queue.bounded<string>(100)

  yield* Queue.offer(queue, "task-1")
  yield* Queue.offer(queue, "task-2")

  const task = yield* Queue.take(queue)

  return task
})
```

有界 Queue 能提供背压，避免生产者无限制地堆积工作。

### 13.2 PubSub

PubSub 适合一个生产者向多个订阅者广播消息。

``` ts
import { Effect, PubSub, Queue } from "effect"

const program = Effect.gen(function* () {
  const bus = yield* PubSub.unbounded<string>()
  const subscriber = yield* PubSub.subscribe(bus)

  yield* PubSub.publish(bus, "user.created")

  const message = yield* Queue.take(subscriber)
  return message
})
```

适用场景：领域事件通知、内部应用事件、任务状态广播和多个后台消费者。

**重要：** Queue 和 PubSub
是进程内协调原语，不是持久化消息队列。进程重启后仍需保留的任务，应写入数据库或使用持久化消息代理。

## 14. 日志、Tracing 与 Metrics

### 14.1 结构化日志

``` ts
const createUser = Effect.gen(function* () {
  yield* Effect.logInfo("Creating user")

  const user = yield* saveUser()

  yield* Effect.logInfo("User created", {
    userId: user.id
  })

  return user
})
```

合理使用 Debug、Info、Warning、Error 等级别，并携带可检索的业务上下文。

### 14.2 命名工作流

``` ts
const createOrder = Effect.fn("OrderService.create")(
  function* (input: CreateOrderInput) {
    const user = yield* getUser(input.userId)
    const order = yield* saveOrder(user, input)

    yield* sendOrderNotification(order)

    return order
  }
)
```

命名重要操作有助于追踪生产问题。

### 14.3 Metrics

常见指标：

-   订单创建总数
-   数据库查询失败数
-   AI 任务成功率
-   外部 API 延迟
-   Queue 吞吐量与积压量

可以把 Effect 的日志、Tracing 和 Metrics 能力与 OpenTelemetry
及现有可观测平台结合。

对于 Electron + Local Agent，可以关注跨边界关联：

``` text
Renderer
   |
   v
Electron IPC
   |
   v
Local Agent
   |
   v
AI Provider
   |
   v
Database
```

重点是让 trace/correlation context
能跨边界传递，而不是每一层各自生成互不关联的记录。

## 15. 测试

依赖注入让应用逻辑可以在不启动真实基础设施的情况下测试。

### 15.1 提供测试 Layer

``` ts
const UserRepositoryTest = Layer.succeed(
  UserRepository,
  {
    findById: (id) =>
      Effect.succeed(
        id === 1
          ? { id: 1, name: "Alice" }
          : null
      ),

    insert: (user) =>
      Effect.succeed({
        id: 2,
        ...user
      })
  }
)
```

### 15.2 测试成功路径

``` ts
import { Effect } from "effect"
import { describe, it, expect } from "vitest"

describe("getUser", () => {
  it("returns an existing user", async () => {
    const program = getUser(1).pipe(
      Effect.provide(UserRepositoryTest)
    )

    const user = await Effect.runPromise(program)

    expect(user).toEqual({
      id: 1,
      name: "Alice"
    })
  })
})
```

### 15.3 测试失败路径

``` ts
it("fails when the user does not exist", async () => {
  const program = getUser(999).pipe(
    Effect.provide(UserRepositoryTest)
  )

  const exit = await Effect.runPromiseExit(program)

  expect(exit._tag).toBe("Failure")
})
```

如果需要断言具体错误，应进一步检查 Exit/Cause 中的失败内容，而不只是断言
`_tag`。

### 15.4 时间相关测试

对于 retry、schedule、timeout 等逻辑，使用 TestClock
控制虚拟时间，避免测试真实等待数秒。

测试分层建议：

  层                   测试方式
  -------------------- -----------------------
  Domain               普通单元测试
  Application          提供测试 Layer
  Infrastructure       集成测试
  HTTP/API             请求与响应测试
  Background workers   可控 Queue 与测试依赖
  时间相关流程         TestClock

## 16. HTTP/API 与应用边界

推荐把 HTTP 层保持得相对薄：

``` text
HTTP Request
     |
     v
Decode & Validate (Schema)
     |
     v
Application Service
     |
     v
Domain Logic
     |
     v
Repository Interface
     |
     v
Database Implementation
     |
     v
HTTP Response
```

Handler 主要负责：

1.  解析并验证外部输入。
2.  调用 Application use case。
3.  将结果和错误转换为 HTTP response。

不要把完整业务工作流塞进 HTTP handler。

如果现有项目使用 TanStack Start，可以让 TanStack Start
继续负责路由、Server Functions 和 HTTP 入口，让 Effect
负责复杂业务工作流、依赖组合和基础设施编排。不必为了使用 Effect
而整体替换现有 Web 框架。

## 17. 推荐项目结构

适合中大型 TypeScript 应用的 feature-oriented 结构：

``` text
src/
├── domain/
│   ├── user/
│   │   ├── user.ts
│   │   ├── user.schema.ts
│   │   └── user.errors.ts
│   └── order/
│       ├── order.ts
│       └── order.errors.ts
│
├── application/
│   ├── user/
│   │   ├── user.service.ts
│   │   └── user.repository.ts
│   └── order/
│       ├── order.service.ts
│       └── order.workflow.ts
│
├── infrastructure/
│   ├── database/
│   │   ├── database.ts
│   │   └── database.layer.ts
│   ├── persistence/
│   │   ├── user.repository.live.ts
│   │   └── order.repository.live.ts
│   └── external/
│       └── ai-provider.ts
│
├── runtime/
│   ├── app.layer.ts
│   └── main.ts
│
└── index.ts
```

职责：

  层               职责
  ---------------- ------------------------------------
  Domain           业务规则、模型、Schema、领域错误
  Application      Use cases、业务工作流、服务契约
  Infrastructure   数据库、API、文件系统、外部服务
  Runtime          Layer 组合、资源生命周期、程序执行
  Entry points     HTTP handlers、IPC handlers、CLI

核心依赖规则：

-   Domain 不依赖 Infrastructure。
-   Application 依赖抽象服务契约。
-   Infrastructure 实现 Application 所需的契约。
-   Runtime 负责组装具体实现。
-   `runPromise` 等执行入口放在受控边界。

## 18. 常用 API 速查

  场景               API
  ------------------ -------------------------
  返回成功值         `Effect.succeed`
  同步副作用         `Effect.sync`
  同步异常           `Effect.try`
  Promise            `Effect.promise`
  Promise 失败映射   `Effect.tryPromise`
  顺序工作流         `Effect.gen`
  转换成功值         `Effect.map`
  依赖前一步结果     `Effect.flatMap`
  命名工作流         `Effect.fn`
  预期失败           `Effect.fail`
  按错误 tag 恢复    `Effect.catchTag`
  转换错误           `Effect.mapError`
  重试               `Effect.retry`
  超时               `Effect.timeout`
  并行执行           `Effect.all`
  批量处理           `Effect.forEach`
  竞争执行           `Effect.race`
  定义服务           `Context.Service`
  提供实现           `Layer.effect`
  常量实现           `Layer.succeed`
  资源管理           `Effect.acquireRelease`
  局部状态           `Ref`
  可订阅状态         `SubscriptionRef`
  进程内任务通信     `Queue`
  广播               `PubSub`
  数据流             `Stream`
  结构化日志         `Effect.logInfo`
  执行程序           `Effect.runPromise`

## 19. 生产实践规范与反模式

### 推荐规范

1.  **保持纯函数纯粹**：确定性转换使用普通函数。
2.  **依赖显式化**：基础设施通过 Service
    注入，不在业务逻辑中访问隐藏的全局单例。
3.  **错误类型化**：预期业务失败使用 tagged errors。
4.  **边界验证**：HTTP、IPC、配置、文件、第三方 API 输入都需要验证。
5.  **结构化并发**：避免无人管理的后台 Promise。
6.  **控制并发**：对数据库和外部 API 设置合理上限。
7.  **运行时靠近边界**：应用内部组合 Effect，入口统一执行。
8.  **避免过度抽象**：不是每个函数都需要 Service、Layer、Schema 和
    Effect。
9.  **保留错误 cause**：方便定位真实故障。
10. **持久化关键任务**：不要把进程内 Queue 当作可靠任务存储。

### 常见反模式

  避免                              推荐
  --------------------------------- ------------------------------------
  `Effect.succeed(doSomething())`   `Effect.sync(() => doSomething())`
  所有函数都包装成 Effect           纯逻辑保留普通函数
  到处使用泛化 `Error`              使用明确的 tagged domain errors
  Service 内访问全局数据库实例      显式依赖 Service
  每个业务方法内部 `runPromise`     在应用边界执行
  无限制并发请求                    有界并发
  无人管理的后台 Promise            结构化 Fiber 与 Scope
  重试所有错误                      只重试可恢复错误
  用内存 Queue 保存关键任务         持久化任务或使用 durable broker
  把 defect 当业务错误吞掉          保留 defect 并做好观测

## 20. v3 到 v4 的迁移注意事项

如果有 Effect v3 经验，不要机械复制旧示例。

重点检查：

-   包组织和 import 路径。
-   `Context.Service` 与服务定义方式。
-   Schema 的新 API 和 codec 模型。
-   Tagged error 的定义方式。
-   Layer 组合和依赖方向。
-   平台、SQL 和生态集成的版本兼容性。
-   模块的稳定性标记。

v4 中并非所有模块都具有相同的稳定性承诺。升级前检查官方迁移文档、release
notes 和当前包的类型定义。

## 21. 学习路径与官方资源

建议按以下顺序学习：

1.  **Foundation**：Effect、pipe、map、flatMap、gen、fn。
2.  **Type safety**：Schema、tagged errors、Option、Result。
3.  **Dependency management**：Context、Service、Layer。
4.  **Production workflows**：Retry、timeout、concurrency、resource
    management。
5.  **Advanced runtime**：Stream、Queue、PubSub、Fiber、Ref。
6.  **Production engineering**：Testing、Tracing、Metrics、HTTP APIs。

不要试图一次学完所有模块。先用一个真实业务流程贯通
Effect、Schema、Service 和 Layer，再逐步引入并发、资源管理和可观测性。

### 官方文档

-   [Effect v4 Getting
    Started](https://effect.website/docs/v4/getting-started)
-   [Effect API Reference](https://effect.website/docs/v4/api)
-   [Schema](https://effect.website/docs/v4/schema/getting-started)
-   [Services](https://effect.website/docs/v4/requirements-management/services)
-   [Layers](https://effect.website/docs/v4/requirements-management/layers)
-   [Expected
    Errors](https://effect.website/docs/v4/error-management/expected-errors)
-   [Effect GitHub](https://github.com/Effect-TS/effect)
-   [Migration
    Guide](https://github.com/Effect-TS/effect/blob/main/MIGRATION.md)

------------------------------------------------------------------------

## 结语：最值得掌握的三个核心

如果只优先掌握三个概念，我建议是：

1.  **Effect.gen**：组合业务工作流。
2.  **Context.Service + Layer**：建立显式依赖架构。
3.  **Schema**：建立运行时数据边界和类型契约。

这三者结合，可以构建结构清晰、可测试、可替换基础设施的 TypeScript
应用，而不需要为了"函数式"而引入大量不必要的抽象。

一个很好的练习项目是任务管理后端：使用 PostgreSQL、typed domain
errors、Repository abstraction、后台 worker、retry policy 和
tracing。它能覆盖 Effect 的大部分核心概念。
